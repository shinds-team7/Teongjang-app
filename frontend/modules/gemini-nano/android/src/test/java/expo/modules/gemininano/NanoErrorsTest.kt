package expo.modules.gemininano

import com.google.mlkit.genai.common.GenAiException.ErrorCode
import org.junit.Assert.assertEquals
import org.junit.Test

class NanoErrorsTest {
  @Test
  fun separatesUnsupportedFromTemporaryStates() {
    assertEquals(NanoErrors.UNSUPPORTED, NanoErrors.codeFor(ErrorCode.NOT_SUPPORTED))
    assertEquals(NanoErrors.UNSUPPORTED, NanoErrors.codeFor(ErrorCode.AICORE_INCOMPATIBLE))
    // AICore still downloading its config is temporary, not "unsupported".
    assertEquals(NanoErrors.PREPARING, NanoErrors.codeFor(ErrorCode.FEATURE_NOT_FOUND))
    assertEquals(NanoErrors.BUSY, NanoErrors.codeFor(ErrorCode.BUSY))
    assertEquals(NanoErrors.QUOTA, NanoErrors.codeFor(ErrorCode.PER_APP_BATTERY_USE_QUOTA_EXCEEDED))
    assertEquals(NanoErrors.DISK, NanoErrors.codeFor(ErrorCode.NOT_ENOUGH_DISK_SPACE))
    assertEquals(NanoErrors.BACKGROUND, NanoErrors.codeFor(ErrorCode.BACKGROUND_USE_BLOCKED))
    assertEquals(NanoErrors.TOO_LARGE, NanoErrors.codeFor(ErrorCode.REQUEST_TOO_LARGE))
    assertEquals(NanoErrors.SYSTEM_UPDATE, NanoErrors.codeFor(ErrorCode.NEEDS_SYSTEM_UPDATE))
    assertEquals(NanoErrors.ERROR, NanoErrors.codeFor(ErrorCode.UNKNOWN))
  }
}
