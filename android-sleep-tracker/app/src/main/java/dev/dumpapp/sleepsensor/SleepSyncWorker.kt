package dev.dumpapp.sleepsensor

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class SleepSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val summary = SleepSyncManager.syncNow(applicationContext, isBackground = true)
        if (!summary.ok && summary.retryable) {
            Result.retry()
        } else {
            Result.success()
        }
    }
}
