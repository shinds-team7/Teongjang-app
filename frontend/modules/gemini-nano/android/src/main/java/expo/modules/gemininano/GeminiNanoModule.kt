package expo.modules.gemininano

import android.os.Build
import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.GenAiException
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * AI 메이트용 기기 내 Gemini Nano(Android AICore). 서버·API 키 없이 기기에서만 추론한다.
 * JS: src/service/mate/nano.ts. 기종 목록을 두지 않고 AICore가 알려 주는 상태만 쓴다.
 *
 * - 한 번에 답변 하나(generate 중 다시 부르면 IN_PROGRESS). cancel(id)·release()로 멈춘다.
 * - 앱이 백그라운드로 가면 진행 중인 답변을 취소한다(AICore도 백그라운드 추론을 막는다).
 * - 대화·프롬프트 내용은 로그로 남기지 않는다.
 */
class GeminiNanoModule : Module() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private var engine: Any? = null
  private var downloadJob: Job? = null
  private var generation: Pair<String, Job>? = null

  private val supported get() = Build.VERSION.SDK_INT >= 26

  @androidx.annotation.RequiresApi(26)
  private fun engine(): NanoEngine = (engine as NanoEngine?) ?: NanoEngine().also { engine = it }

  private fun coded(e: Throwable): CodedException = when (e) {
    is CodedException -> e
    is GenAiException -> CodedException(NanoErrors.codeFor(e.errorCode), retryText(e), null)
    is CancellationException -> CodedException(NanoErrors.CANCELLED, "cancelled", null)
    // Message only (no cause): the cause chain may include prompt text in some library messages.
    else -> CodedException(NanoErrors.ERROR, e.javaClass.simpleName, null)
  }

  /** "retryMs=1234" when AICore says how long to wait (quota / busy). */
  private fun retryText(e: GenAiException): String {
    // No java.time reference in this class: it is loaded at app start on every Android version.
    val ms = if (Build.VERSION.SDK_INT >= 26) NanoRetry.millis(e) else 0L
    return "retryMs=$ms"
  }

  private fun cancelGeneration() {
    generation?.second?.cancel()
    generation = null
  }

  /** Never resolves the NanoEngine class below API 26. */
  private fun closeEngine() {
    if (supported) (engine as? NanoEngine)?.close()
    engine = null
  }

  override fun definition() = ModuleDefinition {
    Name("GeminiNano")
    Events("onDownload", "onChunk")

    /** AVAILABLE | DOWNLOADABLE | DOWNLOADING | UNAVAILABLE. Errors reject with a NanoErrors code. */
    AsyncFunction("status") Coroutine { ->
      if (!supported) return@Coroutine "UNAVAILABLE"
      try {
        engine().status()
      } catch (e: Throwable) {
        throw coded(e)
      }
    }

    /** Starts the model download once; progress arrives as onDownload events. */
    AsyncFunction("download") {
      if (!supported) throw CodedException(NanoErrors.UNSUPPORTED, "api<26", null)
      if (downloadJob?.isActive == true) return@AsyncFunction null
      val nano = engine()
      downloadJob = scope.launch {
        try {
          nano.download().collect { status ->
            when (status) {
              is DownloadStatus.DownloadStarted -> sendEvent("onDownload", mapOf("state" to "started", "total" to status.bytesToDownload))
              is DownloadStatus.DownloadProgress ->
                sendEvent("onDownload", mapOf("state" to "progress", "bytes" to status.totalBytesDownloaded.toDouble()))
              is DownloadStatus.DownloadCompleted -> sendEvent("onDownload", mapOf("state" to "completed"))
              is DownloadStatus.DownloadFailed ->
                sendEvent("onDownload", mapOf("state" to "failed", "code" to NanoErrors.codeFor(status.e.errorCode), "sdkCode" to status.e.errorCode))
            }
          }
        } catch (e: CancellationException) {
          throw e
        } catch (e: Throwable) {
          sendEvent("onDownload", mapOf("state" to "failed", "code" to coded(e).code, "sdkCode" to (e as? GenAiException)?.errorCode))
        }
      }
    }

    AsyncFunction("tokenLimit") Coroutine { ->
      if (!supported) throw CodedException(NanoErrors.UNSUPPORTED, "api<26", null)
      try { engine().tokenLimit() } catch (e: Throwable) { throw coded(e) }
    }

    AsyncFunction("countTokens") Coroutine { system: String, prompt: String ->
      if (!supported) throw CodedException(NanoErrors.UNSUPPORTED, "api<26", null)
      try { engine().countTokens(system, prompt) } catch (e: Throwable) { throw coded(e) }
    }

    /** Loads the model ahead of the first answer (optional). */
    AsyncFunction("warmup") Coroutine { ->
      if (!supported) throw CodedException(NanoErrors.UNSUPPORTED, "api<26", null)
      try { engine().warmup() } catch (e: Throwable) { throw coded(e) }
    }

    /**
     * Streams one answer. Each chunk is sent as onChunk {id, text}; resolves with the whole text.
     * options: temperature (0..1), topK, maxOutputTokens.
     */
    AsyncFunction("generate") { id: String, system: String, prompt: String, options: Map<String, Any?>, promise: Promise ->
      if (!supported) return@AsyncFunction promise.reject(CodedException(NanoErrors.UNSUPPORTED, "api<26", null))
      if (generation?.second?.isActive == true) {
        return@AsyncFunction promise.reject(CodedException("IN_PROGRESS", "busy", null))
      }
      val opts = NanoEngine.Options(
        temperature = (options["temperature"] as? Number)?.toFloat()?.coerceIn(0f, 1f) ?: 0f,
        topK = (options["topK"] as? Number)?.toInt()?.coerceIn(1, 40) ?: 1,
        maxOutputTokens = (options["maxOutputTokens"] as? Number)?.toInt()?.coerceAtLeast(0) ?: 0,
      )
      val nano = engine()
      val job = scope.launch {
        val out = StringBuilder()
        try {
          nano.stream(system, prompt, opts).collect { chunk ->
            val text = chunk.candidates.firstOrNull()?.text.orEmpty()
            if (text.isNotEmpty()) {
              out.append(text)
              sendEvent("onChunk", mapOf("id" to id, "text" to text))
            }
          }
          promise.resolve(out.toString())
        } catch (e: Throwable) {
          promise.reject(coded(e))
        } finally {
          if (generation?.first == id) generation = null
        }
      }
      generation = id to job
    }

    AsyncFunction("cancel") { id: String ->
      if (generation?.first == id) cancelGeneration()
    }

    /** Frees the model (leaving the AI 메이트 screen). The next call creates a new client. */
    AsyncFunction("release") {
      cancelGeneration()
      closeEngine()
    }

    OnActivityEntersBackground { cancelGeneration() }

    OnDestroy {
      cancelGeneration()
      downloadJob?.cancel()
      closeEngine()
      scope.cancel()
    }
  }
}
