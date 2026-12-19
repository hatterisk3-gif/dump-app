package dev.dumpapp.mobile;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;

/** A single lap of light around the metal rim, ending in a star glint. */
final class LaunchOpening extends View {
    private static final float GLINT_ANGLE = -55f;
    private static final float ORBIT_END = .72f;
    private final Paint logo = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint trail = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path star = new Path();
    private final Matrix trailMatrix = new Matrix();
    private final Bitmap icon;
    private final ValueAnimator animation = ValueAnimator.ofFloat(0f, 1f);
    private final Runnable startAfterDraw = this::start;
    private final Runnable onFinished;
    private SweepGradient orbitLight;
    private boolean firstDraw = true;
    private boolean started;
    private float cx, cy, radius, rim, glintX, glintY, progress;

    LaunchOpening(Context context, Runnable onFinished) {
        super(context);
        this.onFinished = onFinished;
        icon = BitmapFactory.decodeResource(getResources(), R.drawable.icon);
        setBackgroundColor(context.getColor(R.color.launch_background));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        setClickable(true);

        trail.setStyle(Paint.Style.STROKE);
        star.moveTo(0f, -1f);
        star.lineTo(.17f, -.17f);
        star.lineTo(.75f, 0f);
        star.lineTo(.17f, .17f);
        star.lineTo(0f, 1f);
        star.lineTo(-.17f, .17f);
        star.lineTo(-.75f, 0f);
        star.lineTo(-.17f, -.17f);
        star.close();

        animation.setDuration(3000);
        animation.setInterpolator(new LinearInterpolator());
        animation.addUpdateListener(value -> {
            progress = value.getAnimatedFraction();
            setAlpha(Math.min(1f, (1f - progress) / .14f));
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

        rim = radius * .84f;
        double radians = Math.toRadians(GLINT_ANGLE);
        glintX = cx + rim * (float) Math.cos(radians);
        glintY = cy + rim * (float) Math.sin(radians);
        orbitLight = new SweepGradient(cx, cy,
                new int[] {0x00b5dfff, 0x00b5dfff, 0x63a6daff, 0xffffffff, 0x00ffffff},
                new float[] {0f, .72f, .92f, .985f, 1f});
        trail.setShader(orbitLight);
    }

    @Override protected void onDraw(Canvas canvas) {
        if (firstDraw) {
            firstDraw = false;
            // Android 12+ normally starts this from the system splash's exit callback.
            if (!started) postDelayed(startAfterDraw, Build.VERSION.SDK_INT >= 31 ? 100 : 0);
        }
        if (radius <= 0f) return;
        canvas.drawCircle(cx, cy, radius, logo);
        if (progress < .79f) {
            float lap = Math.min(1f, progress / ORBIT_END);
            float opacity = Math.min(1f, progress / .08f) * Math.min(1f, (.79f - progress) / .07f);
            // The bright point of the gradient sits 5.4 degrees before its seam.
            trailMatrix.setRotate(GLINT_ANGLE + lap * 360f + 5.4f, cx, cy);
            orbitLight.setLocalMatrix(trailMatrix);
            trail.setStrokeWidth(radius * .078f);
            trail.setAlpha(Math.round(72f * opacity));
            canvas.drawCircle(cx, cy, rim, trail);
            trail.setStrokeWidth(radius * .032f);
            trail.setAlpha(Math.round(255f * opacity));
            canvas.drawCircle(cx, cy, rim, trail);
        }
        if (progress > .71f && progress < .98f) {
            float flash = Math.min((progress - .71f) / .065f, (.98f - progress) / .205f);
            float size = radius * (.09f + .24f * flash);
            canvas.save();
            canvas.translate(glintX, glintY);
            canvas.rotate(18f);
            canvas.scale(size, size);
            glint.setColor(0xff9edbff);
            glint.setAlpha(Math.round(85f * flash));
            canvas.drawPath(star, glint);
            canvas.scale(.78f, .78f);
            glint.setColor(0xffffffff);
            glint.setAlpha(Math.round(255f * flash));
            canvas.drawPath(star, glint);
            canvas.restore();
        }
    }
}
