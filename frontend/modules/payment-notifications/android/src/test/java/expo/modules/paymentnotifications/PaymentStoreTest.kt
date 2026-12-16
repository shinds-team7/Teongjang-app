package expo.modules.paymentnotifications

import java.io.File
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [35])
class PaymentStoreTest {
  @Test fun historyRejectsUnrelatedAndSensitiveTexts() {
    val purchase = "[Web발신]\n삼성카드승인 04/27 10:05 5,000원 가상커피"
    org.junit.Assert.assertTrue(ApprovalHistory.candidate(purchase))
    listOf("인증번호", "거절", "취소", "광고", "환불", "비밀번호", "승인번호", "https://").forEach {
      assertFalse(ApprovalHistory.candidate(purchase + it))
    }
    assertFalse(ApprovalHistory.candidate("친구가 보낸 메시지 " + purchase))
  }

  private val context get() = RuntimeEnvironment.getApplication()

  @After fun clear() { PaymentStore.clear(context) }

  @Test fun `keyword filters default to all and exclusions win`() {
    val text = "KB 가상카페 결제"
    org.junit.Assert.assertTrue(PaymentStore.matches(text, " , ", ""))
    org.junit.Assert.assertTrue(PaymentStore.matches(text, " 신한, kb ", "이체"))
    assertFalse(PaymentStore.matches(text, "신한", ""))
    assertFalse(PaymentStore.matches(text, "가상카페", "KB, 광고"))
  }

  @Test fun `shared text is single use and cannot be read using another token`() {
    val id = SharedApproval.offer("sample")
    org.junit.Assert.assertNull(SharedApproval.take("other"))
    org.junit.Assert.assertEquals("sample", SharedApproval.take(id))
    org.junit.Assert.assertNull(SharedApproval.take(id))
  }

  @Test fun `disabled collection never extracts financial notification text`() {
    PaymentStore.clear(context)
    var extracted = false
    val accepted = PaymentStore.enqueue(context, System.currentTimeMillis()) {
      extracted = true
      JSONObject().put("title", "private notification")
    }
    assertFalse(accepted)
    assertFalse(extracted)
  }

  @Test fun `unreadable encrypted state fails closed instead of collecting plaintext`() {
    context.noBackupFilesDir.mkdirs()
    File(context.noBackupFilesDir, "payment-notifications.bin").writeText("broken encrypted state")
    var extracted = false
    assertThrows(Exception::class.java) {
      PaymentStore.enqueue(context, System.currentTimeMillis()) {
        extracted = true
        JSONObject()
      }
    }
    assertFalse(extracted)
  }
}
