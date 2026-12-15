package expo.modules.budgetnotification

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

class BudgetWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    render(context)
  }

  companion object {
    private data class Value(val date: String, val amount: Long, val time: String)
    // Never persist a ledger value in the widget provider. After process death show the open action.
    private var value: Value? = null
    private fun stamp(pattern: String) = SimpleDateFormat(pattern, Locale.KOREA).apply {
      timeZone = TimeZone.getTimeZone("Asia/Seoul")
    }.format(Date())

    @Synchronized fun update(context: Context, date: String?, amount: Long = 0) {
      value = date?.let { Value(it, amount, stamp("HH:mm")) }
      render(context)
    }

    @Synchronized private fun render(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, BudgetWidget::class.java))
      if (ids.isEmpty()) return
      fun open(path: String, code: Int): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("flexable://$path"))
          .setPackage(context.packageName)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      }
      val view = RemoteViews(context.packageName, R.layout.budget_widget)
      val current = value?.takeIf { it.date == stamp("yyyy-MM-dd") }
      view.setTextViewText(R.id.widget_date, current?.let { "${it.date.substring(5)} ${it.time} 기준" } ?: "텅장관리")
      view.setTextViewText(R.id.widget_amount, current?.let { String.format(Locale.KOREA, "%,d원 남음", it.amount) } ?: "남은 예산 보기")
      view.setOnClickPendingIntent(R.id.widget_home, open("home?source=budget-notification", 71))
      view.setOnClickPendingIntent(R.id.widget_record, open("transactions/new", 72))
      manager.updateAppWidget(ids, view)
    }
  }
}
