package expo.modules.paymentnotifications

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.widget.Toast
import java.util.UUID

// Raw text never enters a link, a saved instance state or the normal notification queue.
internal object SharedApproval {
  private const val TTL = 90_000L
  private data class Pending(val id: String, val text: String, val expires: Long)
  private var pending: Pending? = null

  @Synchronized fun offer(text: String): String {
    val id = UUID.randomUUID().toString()
    pending = Pending(id, text, SystemClock.elapsedRealtime() + TTL)
    Handler(Looper.getMainLooper()).postDelayed({ take(id) }, TTL)
    return id
  }

  @Synchronized fun take(id: String): String? {
    val item = pending?.takeIf { it.id == id } ?: return null
    pending = null
    return item.text.takeIf { SystemClock.elapsedRealtime() < item.expires }
  }

  @Synchronized fun clear() { pending = null }
}

class PaymentShareActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      if (intent.action != Intent.ACTION_SEND || intent.type != "text/plain") return
      val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
      if (text.length !in 1..1500 || !Regex("승인|일시불|할부").containsMatchIn(text) ||
          !Regex("\\d\\s*원").containsMatchIn(text) ||
          Regex("인증|광고|비밀번호|OTP|https?://", RegexOption.IGNORE_CASE).containsMatchIn(text)) {
        Toast.makeText(this, "카드 승인 문자 한 건만 공유해 주세요", Toast.LENGTH_SHORT).show()
        return
      }
      val launch = packageManager.getLaunchIntentForPackage(packageName)?.component ?: return
      val id = SharedApproval.offer(text)
      startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("flexable://transactions/new?approval=$id"))
        .setComponent(launch)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    } catch (_: RuntimeException) {
      SharedApproval.clear()
      Toast.makeText(this, "결제 문자를 불러오지 못했어요. 다시 공유하거나 직접 입력해 주세요", Toast.LENGTH_SHORT).show()
    } finally {
      finish()
    }
  }
}
