package expo.modules.paymentnotifications

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PaymentNotificationsModule : Module() {
  private val context: Context get() = requireNotNull(appContext.reactContext)
  private val change: () -> Unit = { sendEvent("onChange", emptyMap<String, Any>()) }

  private fun allowed(): Boolean {
    val component = ComponentName(context, PaymentNotificationListener::class.java)
    return if (Build.VERSION.SDK_INT >= 27) {
      context.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(component)
    } else {
      Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners")
        ?.split(":")?.contains(component.flattenToString()) == true
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PaymentNotifications")
    Events("onChange")
    OnCreate { PaymentEvents.listeners.add(change) }
    OnDestroy { PaymentEvents.listeners.remove(change) }
    AsyncFunction("status") { owner: String ->
      PaymentStore.status(context, owner) + mapOf("allowed" to allowed(), "connected" to PaymentEvents.connected)
    }
    AsyncFunction("configure") { owner: String, enabled: Boolean ->
      if (enabled) check(allowed()) { "Notification access is required" }
      PaymentStore.configure(context, owner, enabled)
      PaymentEvents.changed()
    }
    AsyncFunction("setReview") { owner: String, review: Boolean ->
      PaymentStore.setReview(context, owner, review)
      PaymentEvents.changed()
    }
    AsyncFunction("setKeywords") { owner: String, include: String, exclude: String ->
      PaymentStore.setKeywords(context, owner, include, exclude)
      PaymentEvents.changed()
    }
    AsyncFunction("setWallet") { owner: String, pkg: String, enabled: Boolean ->
      require(pkg in PaymentStore.wallets)
      PaymentStore.setOptionalSource(context, owner, pkg, enabled)
      PaymentEvents.changed()
    }
    AsyncFunction("setSms") { owner: String, enabled: Boolean ->
      PaymentStore.setSms(context, owner, enabled)
      PaymentEvents.changed()
    }
    AsyncFunction("openSettings") {
      val component = ComponentName(context, PaymentNotificationListener::class.java)
      val detail = if (Build.VERSION.SDK_INT >= 30) Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component.flattenToString()) else null
      if (detail == null || runCatching { context.startActivity(detail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isFailure) {
        context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
    AsyncFunction("reconnect") { owner: String ->
      if (allowed() && !PaymentEvents.connected && PaymentStore.status(context, owner)["enabled"] == true) {
        NotificationListenerService.requestRebind(ComponentName(context, PaymentNotificationListener::class.java))
      }
    }
    AsyncFunction("pending") { owner: String -> PaymentStore.pending(context, owner) }
    AsyncFunction("prepare") { owner: String, id: String, body: String -> PaymentStore.prepare(context, owner, id, body) }
    AsyncFunction("acknowledge") { owner: String, id: String -> PaymentStore.acknowledge(context, owner, id) }
    AsyncFunction("readApprovalHistory") { days: Int -> ApprovalHistory.read(context, days) }
    AsyncFunction("sharedApproval") { id: String -> SharedApproval.take(id) }
    AsyncFunction("clear") { SharedApproval.clear(); PaymentStore.clear(context); DevCaptureStore.clear(context); PaymentEvents.changed() }
    AsyncFunction("setSources") { packages: List<String> -> PaymentSources.set(context, packages) }
    AsyncFunction("devStatus") { DevCaptureStore.status(context) + mapOf("allowed" to allowed()) }
    AsyncFunction("setDevCapture") { enabled: Boolean ->
      if (enabled) check(allowed()) { "Notification access is required" }
      DevCaptureStore.configure(context, enabled)
    }
    AsyncFunction("devCaptures") { DevCaptureStore.list(context) }
  }
}
