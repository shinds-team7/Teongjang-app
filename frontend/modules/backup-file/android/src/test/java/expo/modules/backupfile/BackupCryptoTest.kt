package expo.modules.backupfile

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BackupCryptoTest {
  private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

  // RFC 7914 §11 (PBKDF2-HMAC-SHA256 test vectors)
  @Test
  fun pbkdf2MatchesRfc7914() {
    assertArrayEquals(
      hex("55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783"),
      BackupCrypto.pbkdf2Sha256("passwd".toByteArray(), "salt".toByteArray(), 1, 64),
    )
    assertArrayEquals(
      hex("4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56a1d425a1225833549adb841b51c9b3176a272bdebba1d078478f62b397f33c8d"),
      BackupCrypto.pbkdf2Sha256("Password".toByteArray(), "NaCl".toByteArray(), 80000, 64),
    )
  }

  // Same bytes @noble/hashes gives for the app's own parameters (UTF-8 Korean password, 600k, 32 bytes);
  // frontend/test/local-backup.test.cjs checks the JavaScript side against this value.
  @Test
  fun pbkdf2MatchesTheAppsJavaScriptForAKoreanPassword() {
    val salt = ByteArray(16) { it.toByte() }
    assertEquals(
      "9cc4058ec2c6540435faed0524399b40cb15002ae636df8062c807022b52df9e",
      BackupCrypto.pbkdf2Sha256("텅장 백업 암호 1234".toByteArray(Charsets.UTF_8), salt, 600_000, 32).joinToString("") { "%02x".format(it) },
    )
  }

  @Test
  fun aesGcmRoundTripsAndRefusesAChangedByte() {
    val key = ByteArray(32) { (it * 7).toByte() }
    val nonce = ByteArray(12) { (it + 1).toByte() }
    val aad = "TJL3".toByteArray()
    val plain = "{\"v\":1,\"rows\":[]}".toByteArray()
    val sealed = BackupCrypto.aesGcm(true, key, nonce, aad, plain)!!
    assertEquals(plain.size + 16, sealed.size)
    assertArrayEquals(plain, BackupCrypto.aesGcm(false, key, nonce, aad, sealed))
    sealed[3] = (sealed[3].toInt() xor 1).toByte()
    assertNull(BackupCrypto.aesGcm(false, key, nonce, aad, sealed))
  }

  @Test
  fun aesGcmMatchesTheAppsJavaScriptLayout() {
    val key = ByteArray(32) { (it * 7).toByte() }
    val nonce = ByteArray(12) { (it + 1).toByte() }
    assertEquals(
      "bc8333c22437b8be2b357fa1a4e5a8870db8632b72ac72f6b3db42bb51532f8fea",
      BackupCrypto.aesGcm(true, key, nonce, "TJL3".toByteArray(), "{\"v\":1,\"rows\":[]}".toByteArray())!!.joinToString("") { "%02x".format(it) },
    )
  }
}
