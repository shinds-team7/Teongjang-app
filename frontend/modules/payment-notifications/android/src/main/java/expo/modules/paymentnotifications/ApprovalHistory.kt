package expo.modules.paymentnotifications

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import java.security.MessageDigest

/** Foreground import only. No addresses, sent mail or persistent SMS cache. */
internal object ApprovalHistory {
  private val sender = Regex("""^(\[Web발신]\s*)?\[?(신한|삼성|현대|롯데|KB|국민|NH|농협|우리|하나|BC|비씨)""")
  private val exclude = Regex("""광고|인증|OTP|비밀번호|https?://|이체|대출|승인번호|취소|거절|실패|환불|해외|출금예정|결제예정|송금|인출""", RegexOption.IGNORE_CASE)
  fun candidate(body: String) = body.length in 1..1500 && sender.containsMatchIn(body.trim()) &&
    !exclude.containsMatchIn(body) && Regex("""승인|일시불|할부""").containsMatchIn(body) &&
    Regex("""\d\s*원""").containsMatchIn(body) && Regex("""\d{1,2}[/.]\d{1,2}\s+\d{1,2}:\d{2}""").containsMatchIn(body)

  fun read(context: Context, days: Int): List<Map<String, Any>> {
    require(days in setOf(7, 30, 90))
    check(context.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED)
    val now = System.currentTimeMillis()
    val from = now - days * 86400000L
    val result = mutableListOf<Map<String, Any>>()
    val digest = MessageDigest.getInstance("SHA-256")
    val cursor = checkNotNull(context.contentResolver.query(
      Telephony.Sms.Inbox.CONTENT_URI, arrayOf("_id", "date", "body"),
      "date >= ? AND date <= ? AND (body LIKE ? OR body LIKE ? OR body LIKE ?) AND body LIKE ?",
      arrayOf(from.toString(), now.toString(), "%승인%", "%일시불%", "%할부%", "%원%"), "date DESC"))
    cursor.use {
      while (it.moveToNext()) {
        val body = it.getString(2) ?: continue
        if (!candidate(body)) continue
        val at = it.getLong(1)
        val id = digest.digest(("sms:" + it.getLong(0) + ":" + at + ":" + body).toByteArray()).joinToString("") { b -> "%02x".format(b) }
        result.add(mapOf("id" to id, "postedAt" to at, "body" to body))
        if (result.size > 500) break
      }
    }
    return result
  }
}
