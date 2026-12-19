package dev.dumpapp.mobile;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;

/** Brief native icon shine while the WebView loads underneath. */
final class LaunchOpening extends View {
    private final Paint logo = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint shine = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix shineMatrix = new Matrix();
    private final Bitmap icon;
    private final ValueAnimator animation = ValueAnimator.ofFloat(0f, 1f);
    private final Runnable startAfterDraw = this::start;
    private final Runnable onFinished;
    private LinearGradient highlight;
    private boolean firstDraw = true;
    private boolean started;
    private float cx, cy, radius, progress;

    LaunchOpening(Context context, Runnable onFinished) {
        super(context);
        this.onFinished = onFinished;
        icon = BitmapFactory.decodeResource(getResources(), R.drawable.icon);
        setBackgroundColor(context.getColor(R.color.launch_background));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        setClickable(true);

        animation.setDuration(400);
        animation.setInterpolator(new LinearInterpolator());
        animation.addUpdateListener(value -> {
            progress = value.getAnimatedFraction();
            setAlpha(1f - Math.max(0f, (progress - .70f) / .30f));
            invalidate();
        });
        animation.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animator) {
                removeOpening();
            }
        });
    }

    void start() {
        if (started || !isAttachedToWindow()) return;
        started = true;
        removeCallbacks(startAfterDraw);
        animation.start();
    }

    void dismiss() {
        if (animation.isStarted()) animation.cancel();
        else removeOpening();
    }

    private void removeOpening() {
        removeCallbacks(startAfterDraw);
        if (getParent() instanceof ViewGroup) {
            ((ViewGroup) getParent()).removeView(this);
            onFinished.run();
        }
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        cx = width / 2f;
        cy = height / 2f;
        radius = Math.min(80f * getResources().getDisplayMetrics().density, Math.min(cx, cy) * .75f);
        if (radius <= 0f) return;

        // Crop the square's outer background while keeping the full circular metal ring.
        float side = radius * 2.36f;
        Matrix placement = new Matrix();
        placement.setScale(side / icon.getWidth(), side / icon.getHeight());
        placement.postTranslate(cx - side / 2f, cy - side / 2f);
        BitmapShader iconShader = new BitmapShader(icon, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        iconShader.setLocalMatrix(placement);
        logo.setShader(iconShader);

        float band = radius * .22f;
        highlight = new LinearGradient(-band, -band, band, band,
                new int[] {0x00ffffff, 0x327ed3ff, 0xb8ffffff, 0x327ed3ff, 0x00ffffff},
                new float[] {0f, .34f, .5f, .66f, 1f}, Shader.TileMode.CLAMP);
        shine.setShader(highlight);
    }

    @Override protected void onDraw(Canvas canvas) {
        if (firstDraw) {
            firstDraw = false;
            // Android 12+ normally starts this from the system splash's exit callback.
            if (!started) postDelayed(startAfterDraw, Build.VERSION.SDK_INT >= 31 ? 100 : 0);
        }
        if (radius <= 0f) return;
        canvas.drawCircle(cx, cy, radius, logo);
        if (progress > .06f && progress < .77f) {
            float sweep = (progress - .06f) / .71f;
            shineMatrix.setTranslate(cx + (sweep * 5.2f - 2.6f) * radius, cy);
            highlight.setLocalMatrix(shineMatrix);
            canvas.drawCircle(cx, cy, radius, shine);
        }
    }
}
