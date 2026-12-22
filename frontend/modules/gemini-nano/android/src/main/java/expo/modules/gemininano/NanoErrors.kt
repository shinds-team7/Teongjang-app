package expo.modules.gemininano

import com.google.mlkit.genai.common.GenAiException.ErrorCode

/**
 * Maps the public ML Kit GenAI error codes (genai-common 1.0.0 GenAiException.ErrorCode) to the few states the app shows.
 * The JS side (src/service/mate/nano.ts) knows only these strings.
 */
object NanoErrors {
  const val UNSUPPORTED = "UNSUPPORTED"     // this device cannot run Gemini Nano
  const val PREPARING = "PREPARING"         // AICore is still setting up; try again later
  const val BUSY = "BUSY"                   // short burst limit; retry after a moment
  const val QUOTA = "QUOTA"                 // longer battery/use quota; wait (retryDelay)
  const val DISK = "DISK"                   // not enough storage for the model
  const val BACKGROUND = "BACKGROUND"       // called while the app was not in the foreground
  const val TOO_LARGE = "TOO_LARGE"         // prompt over the token limit
  const val CANCELLED = "CANCELLED"
  const val SYSTEM_UPDATE = "SYSTEM_UPDATE" // AICore / system needs an update
  const val ERROR = "ERROR"                 // anything else: offer "try again"

  fun codeFor(errorCode: Int): String = when (errorCode) {
    ErrorCode.NOT_AVAILABLE, ErrorCode.NOT_SUPPORTED, ErrorCode.AICORE_INCOMPATIBLE -> UNSUPPORTED
    ErrorCode.FEATURE_NOT_FOUND -> PREPARING
    ErrorCode.BUSY -> BUSY
    ErrorCode.PER_APP_BATTERY_USE_QUOTA_EXCEEDED -> QUOTA
    ErrorCode.NOT_ENOUGH_DISK_SPACE -> DISK
    ErrorCode.BACKGROUND_USE_BLOCKED -> BACKGROUND
    ErrorCode.REQUEST_TOO_LARGE -> TOO_LARGE
    ErrorCode.CANCELLED -> CANCELLED
    ErrorCode.NEEDS_SYSTEM_UPDATE -> SYSTEM_UPDATE
    else -> ERROR
  }
}
