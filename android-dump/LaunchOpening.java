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
import android.graphics.Path;
import android.graphics.RadialGradient;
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
    private static final float TRAIL_HEAD = .985f;
    private static final int[] SPARK_ANGLES = {-104, -61, -32, 3, 37, 76, 116};
    private static final float[] SPARK_TRAVEL = {.38f, .62f, .51f, .78f, .64f, .47f, .30f};
    private final Paint logo = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint trail = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bloom = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ray = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path star = new Path();
    private final Matrix trailMatrix = new Matrix();
    private final float[] sparkX = new float[SPARK_ANGLES.length];
    private final float[] sparkY = new float[SPARK_ANGLES.length];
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
        ray.setShader(new LinearGradient(-1.16f, 0f, 1.16f, 0f,
                new int[] {0x0020bfff, 0x9b58dfff, 0xffffffff, 0x9b58dfff, 0x0020bfff},
                new float[] {0f, .34f, .5f, .66f, 1f}, Shader.TileMode.CLAMP));
        star.moveTo(0f, -1f);
        star.lineTo(.095f, -.11f);
        star.lineTo(.67f, 0f);
        star.lineTo(.095f, .11f);
        star.lineTo(0f, 1f);
        star.lineTo(-.095f, .11f);
        star.lineTo(-.67f, 0f);
        star.lineTo(-.095f, -.11f);
        star.close();
        for (int i = 0; i < SPARK_ANGLES.length; i++) {
            double angle = Math.toRadians(GLINT_ANGLE + SPARK_ANGLES[i]);
            sparkX[i] = (float) Math.cos(angle);
            sparkY[i] = (float) Math.sin(angle);
        }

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
                new int[] {0x002abfff, 0x002abfff, 0x482886ff, 0xe94ae3ff, 0xffffffff, 0x002abfff},
                new float[] {0f, .69f, .82f, .956f, TRAIL_HEAD, 1f});
        trail.setShader(orbitLight);
        bloom.setShader(new RadialGradient(glintX, glintY, radius * .59f,
                new int[] {0xecf5ffff, 0x994bcfff, 0x3a168aff, 0x00168aff},
                new float[] {0f, .18f, .47f, 1f}, Shader.TileMode.CLAMP));
    }

    @Override protected void onDraw(Canvas canvas) {
        if (firstDraw) {
            firstDraw = false;
            // Android 12+ normally starts this from the system splash's exit callback.
            if (!started) postDelayed(startAfterDraw, Build.VERSION.SDK_INT >= 31 ? 100 : 0);
        }
        if (radius <= 0f) return;
        canvas.drawCircle(cx, cy, radius, logo);
        if (progress < .80f) drawOrbit(canvas);
        if (progress > ORBIT_END && progress < .95f) drawGlint(canvas);
        if (progress > .745f && progress < .98f) drawSparks(canvas);
    }

    private void drawOrbit(Canvas canvas) {
        float lap = Math.min(1f, progress / ORBIT_END);
        float opacity = Math.min(1f, progress / .06f) * Math.min(1f, (.80f - progress) / .08f);
        float rotation = GLINT_ANGLE + (lap + 1f - TRAIL_HEAD) * 360f;
        // A broad, translucent glow sits behind the two narrow, machined edges.
        trailMatrix.setRotate(rotation, cx, cy);
        orbitLight.setLocalMatrix(trailMatrix);
        paintRing(canvas, rim, .104f, 102f * opacity);
        paintRing(canvas, rim, .022f, 255f * opacity);
        trailMatrix.setRotate(rotation - 13f, cx, cy);
        orbitLight.setLocalMatrix(trailMatrix);
        paintRing(canvas, rim - radius * .057f, .014f, 196f * opacity);
    }

    private void paintRing(Canvas canvas, float track, float width, float alpha) {
        trail.setStrokeWidth(radius * width);
        trail.setAlpha(Math.round(alpha));
        canvas.drawCircle(cx, cy, track, trail);
    }

    private void drawGlint(Canvas canvas) {
        float flash = Math.min((progress - ORBIT_END) / .037f, (.95f - progress) / .193f);
        float size = radius * (.14f + .52f * flash);
        bloom.setAlpha(Math.round(200f * flash));
        canvas.drawCircle(glintX, glintY, radius * .59f, bloom);

        canvas.save();
        canvas.translate(glintX, glintY);
        canvas.rotate(18f);
        canvas.scale(size, size);
        ray.setAlpha(Math.round(234f * flash));
        canvas.drawRect(-1.16f, -.018f, 1.16f, .018f, ray);
        glint.setColor(0xff7be5ff);
        glint.setAlpha(Math.round(228f * flash));
        canvas.drawPath(star, glint);
        canvas.rotate(45f);
        canvas.scale(.41f, .41f);
        canvas.drawPath(star, glint);
        canvas.restore();

        canvas.save();
        canvas.translate(glintX, glintY);
        canvas.rotate(18f);
        canvas.scale(size * .83f, size * .83f);
        glint.setColor(0xfff8fdff);
        glint.setAlpha(Math.round(255f * flash));
        canvas.drawPath(star, glint);
        canvas.restore();
    }

    private void drawSparks(Canvas canvas) {
        float phase = (progress - .745f) / .235f;
        float travel = 1f - (1f - phase) * (1f - phase);
        float opacity = Math.min(1f, phase / .13f) * (1f - phase);
        for (int i = 0; i < SPARK_ANGLES.length; i++) {
            float distance = radius * (.06f + SPARK_TRAVEL[i] * travel);
            float tail = radius * (.025f + SPARK_TRAVEL[i] * .18f * (1f - phase));
            glint.setColor(i % 2 == 0 ? 0xff70deff : 0xfff1fcff);
            glint.setAlpha(Math.round(255f * opacity));
            glint.setStrokeWidth(radius * (i % 3 == 0 ? .022f : .012f));
            canvas.drawLine(glintX + sparkX[i] * (distance - tail),
                    glintY + sparkY[i] * (distance - tail),
                    glintX + sparkX[i] * distance, glintY + sparkY[i] * distance, glint);
        }
    }
}
