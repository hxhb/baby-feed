export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // 临时数据清理始终启用：即使未开启提醒、也没有外部 cron，
    // Webhook 事件与提醒日志也不应无限增长。
    const { startRetentionMaintenance } = await import('@/lib/retention')
    startRetentionMaintenance()

    // 调度器只在显式启用时才加载，避免为未使用的后台任务常驻内存
    if (process.env.REMINDER_ENABLED === 'true') {
      const { reminderScheduler } = await import('@/lib/reminder-scheduler')
      reminderScheduler.start()
    }
  }
}
