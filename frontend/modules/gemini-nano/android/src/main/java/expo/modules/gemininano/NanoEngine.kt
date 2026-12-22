package expo.modules.gemininano

import androidx.annotation.RequiresApi
import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.common.GenAiException
import com.google.mlkit.genai.prompt.GenerateContentResponse
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.SystemInstruction
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import kotlinx.coroutines.flow.Flow

/**
 * The only class that touches ML Kit GenAI. Created only on API 26+ (the library's minSdk).
 * Uses the GA surface of genai-prompt 1.0.0: status, download, system instruction + text, streaming.
 * No experimental structured output / function calling: the app parses and validates plain text itself.
 */
@RequiresApi(26)
internal class NanoEngine {
  private var model: GenerativeModel? = null

  private fun client(): GenerativeModel = model ?: Generation.getClient().also { model = it }

  suspend fun status(): String = when (client().checkStatus()) {
    FeatureStatus.AVAILABLE -> "AVAILABLE"
    FeatureStatus.DOWNLOADABLE -> "DOWNLOADABLE"
    FeatureStatus.DOWNLOADING -> "DOWNLOADING"
    else -> "UNAVAILABLE"
  }

  fun download(): Flow<DownloadStatus> = client().download()

  suspend fun warmup() = client().warmup()

  suspend fun tokenLimit(): Int = client().getTokenLimit()

  private fun request(system: String, prompt: String, options: Options) =
    generateContentRequest(SystemInstruction(system), TextPart(prompt)) {
      temperature = options.temperature
      topK = options.topK
      if (options.maxOutputTokens > 0) maxOutputTokens = options.maxOutputTokens
    }

  suspend fun countTokens(system: String, prompt: String): Int =
    client().countTokens(request(system, prompt, Options())).totalTokens

  fun stream(system: String, prompt: String, options: Options): Flow<GenerateContentResponse> =
    client().generateContentStream(request(system, prompt, options))

  fun close() {
    model?.close()
    model = null
  }

  data class Options(val temperature: Float = 0f, val topK: Int = 1, val maxOutputTokens: Int = 0)
}


/** java.time (GenAiException.retryDelay) exists only from API 26, so it is read only here. */
@RequiresApi(26)
internal object NanoRetry {
  fun millis(e: GenAiException): Long = e.retryDelay?.toMillis() ?: 0L
}
