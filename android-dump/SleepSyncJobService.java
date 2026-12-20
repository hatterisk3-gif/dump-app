package dev.dumpapp.mobile;

import android.app.job.JobParameters;
import android.app.job.JobService;

public final class SleepSyncJobService extends JobService {
    private volatile boolean stopped;
    private volatile boolean running;

    @Override
    public boolean onStartJob(JobParameters params) {
        stopped = false;
        running = true;
        new Thread(() -> {
            boolean needsRetry = false;
            try {
                SleepSyncManager.SyncSummary summary =
                        SleepSyncManager.syncNow(getApplicationContext(), true);
                needsRetry = !summary.ok && summary.retryable;
            } catch (Exception ignored) {
            } finally {
                running = false;
                if (!stopped) {
                    jobFinished(params, needsRetry);
                }
            }
        }, "dump-sleep-sync-job").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        stopped = true;
        return running;
    }
}
