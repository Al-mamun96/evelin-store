export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startCourierAutoSync } = await import('./lib/steadfast.ts');
    startCourierAutoSync();
    const { startRecoverySweep } = await import('./lib/checkouts.ts');
    startRecoverySweep();
    const { startLowStockSweep } = await import('./lib/inventory-insights.ts');
    startLowStockSweep();
    const { startBackupSweep } = await import('./lib/backup-status.ts');
    startBackupSweep();
  }
}
