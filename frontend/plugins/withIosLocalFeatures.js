const { withEntitlementsPlist, withInfoPlist } = require("expo/config-plugins");

// Register first so these mods run after the shared notification and picker plugins.
// The app has no voice features (3.1): keep microphone/speech usage strings out even if a library adds them.
module.exports = function withIosLocalFeatures(config) {
  withEntitlementsPlist(config, (mod) => {
    // Scheduling local reminders needs no APNs entitlement or push credentials.
    delete mod.modResults["aps-environment"];
    return mod;
  });
  return withInfoPlist(config, (mod) => {
    delete mod.modResults.NSMicrophoneUsageDescription;
    delete mod.modResults.NSSpeechRecognitionUsageDescription;
    delete mod.modResults.GADDelayAppMeasurementInit;
    return mod;
  });
};
