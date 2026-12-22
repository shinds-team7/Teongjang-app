package expo.modules.backupfile

import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlin.math.min

/**
 * The two primitives of the TJL3 backup file (frontend/src/local/backup.ts), done by the platform instead of
 * JavaScript. Same algorithms and parameters, so files stay readable by either side:
 * PBKDF2-HMAC-SHA256 over the raw UTF-8 password bytes (no char-to-byte step inside the JDK), and AES-256-GCM
 * with a 128-bit tag appended to the ciphertext (the layout @noble/ciphers uses).
 */
internal object BackupCrypto {
  fun pbkdf2Sha256(password: ByteArray, salt: ByteArray, iterations: Int, length: Int): ByteArray {
    require(password.isNotEmpty() && iterations in 1..10_000_000 && length in 1..1024) { "Bad PBKDF2 input" }
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(password, "HmacSHA256"))
    val out = ByteArray(length)
    val u = ByteArray(32)
    val t = ByteArray(32)
    var block = 1
    var offset = 0
    while (offset < length) {
      mac.update(salt)
      mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
      mac.doFinal(u, 0)
      System.arraycopy(u, 0, t, 0, 32)
      for (i in 1 until iterations) {
        mac.update(u)
        mac.doFinal(u, 0)
        for (j in 0 until 32) t[j] = (t[j].toInt() xor u[j].toInt()).toByte()
      }
      System.arraycopy(t, 0, out, offset, min(32, length - offset))
      offset += 32
      block++
    }
    u.fill(0)
    t.fill(0)
    return out
  }

  /** Encrypts, or decrypts and checks the tag. A failed check (wrong key or changed bytes) returns null. */
  fun aesGcm(encrypt: Boolean, key: ByteArray, nonce: ByteArray, aad: ByteArray, data: ByteArray): ByteArray? {
    require(key.size == 32 && nonce.size == 12) { "Bad AES-GCM input" }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(if (encrypt) Cipher.ENCRYPT_MODE else Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
    cipher.updateAAD(aad)
    return try {
      cipher.doFinal(data)
    } catch (e: AEADBadTagException) {
      null
    }
  }
}
