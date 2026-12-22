package expo.modules.backupfile

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.io.Serializable

/**
 * Backup files without JavaScript doing the heavy parts:
 * - create(): Android's own "save as" screen (ACTION_CREATE_DOCUMENT). The person picks a place and a name,
 *   and the app gets access to that one file only. No folder access, no storage permission.
 * - write(): writes the bytes and reads them back to check them.
 * - pbkdf2() / aesGcm(): the backup file's key derivation and encryption (BackupCrypto).
 */
class BackupFileModule : Module() {
  private lateinit var createLauncher: AppContextActivityResultLauncher<CreateOptions, String?>

  private val resolver
    get() = requireNotNull(appContext.reactContext) { "No React context" }.contentResolver

  override fun definition() = ModuleDefinition {
    Name("BackupFile")

    RegisterActivityContracts {
      createLauncher = registerForActivityResult(CreateDocumentContract())
    }

    /** Opens the save screen. Returns the new file's uri, or null when the person backs out. */
    AsyncFunction("create") Coroutine { name: String, mime: String ->
      createLauncher.launch(CreateOptions(name, mime))
    }

    AsyncFunction("write") { uri: String, bytes: ByteArray ->
      val target = Uri.parse(uri)
      try {
        val out = resolver.openOutputStream(target, "w") ?: throw IOException("No output stream")
        out.use { it.write(bytes) }
        val back = resolver.openInputStream(target) ?: throw IOException("No input stream")
        val same = back.use { input ->
          val buffer = ByteArray(64 * 1024)
          var at = 0
          var ok = true
          while (ok) {
            val n = input.read(buffer)
            if (n < 0) break
            if (at + n > bytes.size) ok = false
            else for (i in 0 until n) if (buffer[i] != bytes[at + i]) { ok = false; break }
            at += n
          }
          ok && at == bytes.size
        }
        if (!same) throw CodedException("ERR_BACKUP_VERIFY", "Saved file differs", null)
        bytes.size
      } catch (e: IOException) {
        val text = (e.message ?: "") + (e.cause?.message ?: "")
        if (text.contains("ENOSPC") || text.contains("No space", ignoreCase = true)) {
          throw CodedException("ERR_BACKUP_NO_SPACE", "No space left", e)
        }
        throw CodedException("ERR_BACKUP_WRITE", e.message, e)
      }
    }

    /** Removes a file this app created but could not finish. False when the provider does not allow it. */
    AsyncFunction("remove") { uri: String ->
      try {
        DocumentsContract.deleteDocument(resolver, Uri.parse(uri))
      } catch (e: Exception) {
        false
      }
    }

    AsyncFunction("pbkdf2") { password: ByteArray, salt: ByteArray, iterations: Int, length: Int ->
      BackupCrypto.pbkdf2Sha256(password, salt, iterations, length)
    }

    AsyncFunction("aesGcm") { encrypt: Boolean, key: ByteArray, nonce: ByteArray, aad: ByteArray, data: ByteArray ->
      BackupCrypto.aesGcm(encrypt, key, nonce, aad, data)
    }
  }
}

internal data class CreateOptions(val name: String, val mime: String) : Serializable

internal class CreateDocumentContract : AppContextActivityResultContract<CreateOptions, String?> {
  override fun createIntent(context: Context, input: CreateOptions): Intent =
    Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = input.mime
      putExtra(Intent.EXTRA_TITLE, input.name)
    }

  override fun parseResult(input: CreateOptions, resultCode: Int, intent: Intent?): String? =
    if (resultCode != Activity.RESULT_OK) null else intent?.data?.toString()
}
