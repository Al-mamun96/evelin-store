export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startCourierAutoSync } = await import('./lib/steadfast.ts');
    startCourierAutoSync();
    const { startRecoverySweep } = await import('./lib/checkouts.ts');
    startRecoverySweep();
  }
}
