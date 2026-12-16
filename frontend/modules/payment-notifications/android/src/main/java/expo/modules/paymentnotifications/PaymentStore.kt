package expo.modules.paymentnotifications

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject

/** No tokens or network requests. The queue is encrypted with a non-exportable Android Keystore key. */
internal object PaymentStore {
  private const val ALIAS = "flexable-payment-notifications-v1"
  private const val RETENTION = 7L * 24 * 60 * 60 * 1000
  private const val LIMIT = 200

  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "payment-notifications.bin"))

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }

  private fun read(context: Context): JSONObject = readEncrypted(file(context))

  private fun write(context: Context, state: JSONObject) = writeEncrypted(file(context), state)

  /** 같은 Keystore 키로 암호화한 JSON 파일 읽기(개발자용 원문 확인 저장소도 같이 쓴다). 파일이 없으면 빈 상태 */
  internal fun readEncrypted(source: AtomicFile): JSONObject {
    if (!source.baseFile.exists()) return JSONObject()
    val envelope = JSONObject(String(source.readFully(), Charsets.UTF_8))
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(envelope.getString("iv"), Base64.NO_WRAP)))
    return JSONObject(String(cipher.doFinal(Base64.decode(envelope.getString("data"), Base64.NO_WRAP)), Charsets.UTF_8))
  }

  internal fun writeEncrypted(target: AtomicFile, state: JSONObject) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    val envelope = JSONObject()
      .put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
      .put("data", Base64.encodeToString(cipher.doFinal(state.toString().toByteArray(Charsets.UTF_8)), Base64.NO_WRAP))
    val stream = target.startWrite()
    try {
      stream.write(envelope.toString().toByteArray(Charsets.UTF_8))
      target.finishWrite(stream)
    } catch (error: Exception) {
      target.failWrite(stream)
      throw error
    }
  }

  private fun prune(state: JSONObject): JSONObject {
    val since = System.currentTimeMillis() - RETENTION
    if (state.optLong("lastCollectedAt") < since) state.remove("lastCollectedAt")
    val queue = state.optJSONArray("queue") ?: JSONArray()
    val kept = JSONArray()
    var expired = 0
    for (i in 0 until queue.length()) {
      val row = queue.getJSONObject(i)
      if (row.getLong("postedAt") >= since) kept.put(row) else expired++
    }
    val done = state.optJSONObject("done") ?: JSONObject()
    done.keys().asSequence().toList().forEach { if (done.optLong(it) < since) done.remove(it) }
    return state.put("queue", kept).put("done", done)
      .put("dropped", state.optInt("dropped") + expired)
  }

  @Synchronized fun status(context: Context, owner: String): Map<String, Any> {
    val state = prune(read(context))
    if (!state.optBoolean("deviceConsent") || state.optString("owner") != owner) return mapOf("enabled" to false, "pending" to 0, "dropped" to 0)
    write(context, state)
    return mapOf("enabled" to state.optBoolean("enabled"), "sms" to state.has("smsAt"),
      "include" to state.optString("include"), "exclude" to state.optString("exclude"),
      "wallets" to wallets.filter { state.has(it) }, "review" to state.optBoolean("review"),
      "lastCollectedAt" to state.optLong("lastCollectedAt"), "pending" to state.getJSONArray("queue").length(), "dropped" to state.optInt("dropped"))
  }

  @Synchronized fun reviewing(context: Context) = read(context).optBoolean("review")

  @Synchronized fun setKeywords(context: Context, owner: String, include: String, exclude: String) {
    val state = prune(read(context))
    check(state.optString("owner") == owner && state.optBoolean("enabled"))
    require(include.length <= 120 && exclude.length <= 120)
    write(context, state.put("include", include).put("exclude", exclude))
  }

  internal fun matches(text: String, include: String, exclude: String): Boolean {
    fun words(value: String) = value.split(',').map { it.trim() }.filter { it.isNotEmpty() }
    val allowed = words(include)
    return words(exclude).none { text.contains(it, ignoreCase = true) } &&
      (allowed.isEmpty() || allowed.any { text.contains(it, ignoreCase = true) })
  }

  @Synchronized fun setReview(context: Context, owner: String, review: Boolean) {
    val state = prune(read(context))
    check(state.optString("owner") == owner && state.optBoolean("enabled"))
    write(context, state.put("review", review))
  }

  @Synchronized fun setSms(context: Context, owner: String, enabled: Boolean) {
    setOptionalSource(context, owner, "smsAt", enabled)
  }

  val wallets = setOf("viva.republica.toss", "com.kakaopay.app", "com.kakaobank.channel",
    "com.kbstar.kbbank",
    "com.shinhan.sbanking",
    "com.hanabank.oqf",
    "com.wooribank.smart.npib",
    "nh.smart.banking",
    "com.ibk.android.ionebank",
    "com.kbankwith.smartbank",
    "com.scbank.ma30",
    "kr.co.dgb.dgbm",
    "kr.co.busanbank.mbp",
    "com.hanaskcard.paycla",
    "com.wooricard.smartapp",
    "kvp.jjy.MispAndroid320")

  @Synchronized fun setOptionalSource(context: Context, owner: String, key: String, enabled: Boolean) {
    require(key == "smsAt" || key in wallets)
    val state = prune(read(context))
    check(state.optString("owner") == owner && state.optBoolean("enabled"))
    if (enabled) state.put(key, System.currentTimeMillis())
    else {
      state.remove(key)
      val queue = state.getJSONArray("queue")
      for (i in queue.length() - 1 downTo 0) {
        val pkg = queue.getJSONObject(i).optString("packageName")
        if (if (key == "smsAt") isSms(pkg) else pkg == key) queue.remove(i)
      }
    }
    write(context, state)
  }

  fun isSms(pkg: String) = pkg == "com.google.android.apps.messaging" || pkg == "com.samsung.android.messaging"

  @Synchronized fun configure(context: Context, owner: String, enabled: Boolean) {
    val old = read(context)
    val state = if (old.optBoolean("deviceConsent") && old.optString("owner") == owner) prune(old) else JSONObject().put("owner", owner)
    // Revoking consent removes raw pending notifications. Keep only hashes to prevent re-import on reconnect.
    if (!enabled) {
      state.put("queue", JSONArray()).remove("smsAt")
      state.remove("include")
      state.remove("exclude")
      wallets.forEach { state.remove(it) }
      state.remove("lastCollectedAt")
    }
    if (enabled && !state.optBoolean("enabled")) state.put("enabledAt", System.currentTimeMillis())
    write(context, state.put("enabled", enabled).put("deviceConsent", enabled))
  }

  @Synchronized fun clear(context: Context) { file(context).delete() }

  @Synchronized fun enqueue(context: Context, postedAt: Long, source: String = "", content: () -> JSONObject?): Boolean {
    val state = prune(read(context))
    if (!state.optBoolean("deviceConsent")) return false
    if (isSms(source) && postedAt < state.optLong("smsAt", Long.MAX_VALUE)) return false
    if (source in wallets && postedAt < state.optLong(source, Long.MAX_VALUE)) return false
    // Do not even extract notification text until consent and the collection start time are checked.
    if (!state.optBoolean("enabled") || postedAt < state.optLong("enabledAt")) return false
    val row = content() ?: return false
    if (!matches(row.optString("title") + "\n" + row.optString("body"),
        state.optString("include"), state.optString("exclude"))) return false
    val queue = state.getJSONArray("queue")
    val id = row.getString("id")
    if (state.getJSONObject("done").has(id) || (0 until queue.length()).any { queue.getJSONObject(it).getString("id") == id }) return false
    if (queue.length() >= LIMIT) {
      write(context, state.put("dropped", state.optInt("dropped") + 1))
      return false
    }
    queue.put(row)
    state.put("lastCollectedAt", postedAt)
    write(context, state)
    return true
  }

  @Synchronized fun pending(context: Context, owner: String): List<Map<String, Any>> {
    val state = prune(read(context))
    if (state.optString("owner") != owner || !state.optBoolean("enabled")) return emptyList()
    write(context, state)
    val queue = state.getJSONArray("queue")
    return (0 until queue.length()).map {
      val row = queue.getJSONObject(it)
      mapOf("id" to row.getString("id"), "packageName" to row.optString("packageName", PaymentSources.SHINHAN), "title" to row.getString("title"), "body" to row.getString("body"), "postedAt" to row.getLong("postedAt"), "prepared" to row.optString("prepared"))
    }
  }

  @Synchronized fun prepare(context: Context, owner: String, id: String, body: String): String {
    val state = prune(read(context))
    check(state.optString("owner") == owner && state.optBoolean("enabled")) { "Collection is disabled" }
    val queue = state.getJSONArray("queue")
    val row = (0 until queue.length()).map { queue.getJSONObject(it) }.firstOrNull { it.getString("id") == id }
      ?: error("Notification is no longer pending")
    if (row.optString("prepared").isEmpty()) row.put("prepared", body)
    write(context, state)
    return row.getString("prepared")
  }

  @Synchronized fun acknowledge(context: Context, owner: String, id: String) {
    val state = prune(read(context))
    if (state.optString("owner") != owner) return
    val queue = state.getJSONArray("queue")
    val kept = JSONArray()
    for (i in 0 until queue.length()) if (queue.getJSONObject(i).getString("id") != id) kept.put(queue.getJSONObject(i))
    state.getJSONObject("done").put(id, System.currentTimeMillis())
    write(context, state.put("queue", kept))
  }
}
