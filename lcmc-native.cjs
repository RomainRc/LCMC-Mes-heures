// Capacitor supplies this variable to lifecycle hooks for each requested platform.
const platform = process.env.CAPACITOR_PLATFORM_NAME;
if (platform === 'ios') {
  require('./lcmc-ios.cjs');
} else if (platform === 'android') {
  require('./lcmc-widget.cjs');
  require('./lcmc-system-bars.cjs');
  require('./lcmc-launcher.cjs');
  require('./lcmc-print.cjs');
} else {
  throw new Error('Choisis la plateforme : npx cap sync ios ou npx cap sync android.');
}
