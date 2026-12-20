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
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.SoundPool;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;

/** Counter-rotating chrome reflections and a diagonal sweep across the badge. */
final class LaunchOpening extends View {
    private static final float GLINT_ANGLE = -45f;
    private static final float ORBIT_END = .72f;
    private final Paint sheen = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint logo = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint trail = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bloom = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ray = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path star = new Path();
    private final Matrix trailMatrix = new Matrix();
    private final Matrix sheenMatrix = new Matrix();
    private final Bitmap icon;
    private final ValueAnimator animation = ValueAnimator.ofFloat(0f, 1f);
    private final Runnable startAfterDraw = this::start;
    private final Runnable onFinished;
    private final AudioManager audio;
    private SoundPool sounds;
    private int sweepSound, glintSound;
    private SweepGradient orbitLight;
    private boolean firstDraw = true;
    private boolean started;
    private float cx, cy, radius, rim, glintX, glintY, progress;

    LaunchOpening(Context context, Runnable onFinished) {
        super(context);
        this.onFinished = onFinished;
        audio = context.getSystemService(AudioManager.class);
        if (soundEnabled()) {
            sounds = new SoundPool.Builder().setMaxStreams(2)
                    .setAudioAttributes(new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    .build();
            sweepSound = sounds.load(context, R.raw.chrome_sweep, 1);
            glintSound = sounds.load(context, R.raw.chrome_glint, 1);
        }
        icon = BitmapFactory.decodeResource(getResources(), R.drawable.icon);
        setBackgroundColor(context.getColor(R.color.launch_background));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        setClickable(true);

        trail.setStyle(Paint.Style.STROKE);
        ray.setShader(new LinearGradient(-1.16f, 0f, 1.16f, 0f,
                new int[] {0x00aaccff, 0x9bbad6ff, 0xffffffff, 0x9bbad6ff, 0x00aaccff},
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
        animation.setDuration(4200);
        animation.setInterpolator(new LinearInterpolator());
        animation.addUpdateListener(value -> {
            progress = value.getAnimatedFraction();
            // Trigger from the visual timeline, including when Android scales animation speed.
            if (sounds != null && progress >= .035f && sweepSound != 0) {
                if (progress < .10f) playCue(sweepSound, .48f);
                sweepSound = 0;
            }
            if (sounds != null && progress >= ORBIT_END && glintSound != 0) {
                if (progress < .80f) playCue(glintSound, .36f);
                glintSound = 0;
            }
            setAlpha(Math.min(1f, (1f - progress) / .18f));
            invalidate();
        });
        animation.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animator) {
                removeOpening();
            }
        });
    }

    private boolean soundEnabled() {
        return audio != null && audio.getRingerMode() == AudioManager.RINGER_MODE_NORMAL
                && audio.getStreamVolume(AudioManager.STREAM_MUSIC) > 0
                && !audio.isMusicActive();
    }

    private void playCue(int sound, float volume) {
        if (soundEnabled()) sounds.play(sound, volume, volume, 1, 0, 1f);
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
        if (sounds != null) {
            sounds.release();
            sounds = null;
        }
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

        // Ring centers in icon-512.png are about 177 and 144 px from the center.
        rim = radius * .816f;
        double radians = Math.toRadians(GLINT_ANGLE);
        glintX = cx + rim * (float) Math.cos(radians);
        glintY = cy + rim * (float) Math.sin(radians);
        orbitLight = new SweepGradient(cx, cy,
                new int[] {0xffffffff, 0xb7daeaff, 0x00daeaff, 0x79050b15, 0x00050b15,
                        0xbaf4faff, 0x00daeaff, 0x00162030, 0x90162030, 0x00daeaff, 0xffffffff},
                new float[] {0f, .014f, .09f, .19f, .37f, .5f, .58f, .73f, .85f, .95f, 1f});
        trail.setShader(orbitLight);
        sheen.setShader(new LinearGradient(-.48f * radius, 0f, .48f * radius, 0f,
                new int[] {0x00060c16, 0x56060c16, 0x00dbeaff, 0x48c4dcff, 0xabffffff,
                        0x47f4faff, 0x00dbeaff, 0x28ffffff, 0x00ffffff},
                new float[] {0f, .22f, .35f, .46f, .5f, .54f, .68f, .76f, 1f},
                Shader.TileMode.CLAMP));
        halo.setShader(new RadialGradient(cx, cy, radius * 1.75f,
                new int[] {0x005777a0, 0x455777a0, 0x005777a0},
                new float[] {0f, .49f, 1f}, Shader.TileMode.CLAMP));
        bloom.setShader(new RadialGradient(glintX, glintY, radius * .59f,
                new int[] {0xecffffff, 0x99d4e6ff, 0x3a9dbbe1, 0x009dbbe1},
                new float[] {0f, .18f, .47f, 1f}, Shader.TileMode.CLAMP));
    }

    @Override protected void onDraw(Canvas canvas) {
        if (firstDraw) {
            firstDraw = false;
            // Android 12+ normally starts this from the system splash's exit callback.
            if (!started) postDelayed(startAfterDraw, Build.VERSION.SDK_INT >= 31 ? 100 : 0);
        }
        if (radius <= 0f) return;
        float lift = 1f - (1f - progress) * (1f - progress);
        canvas.save();
        canvas.scale(1f + .055f * lift, 1f + .055f * lift, cx, cy);
        halo.setAlpha(Math.round(255f * Math.min(1f, progress / .35f)));
        canvas.drawCircle(cx, cy, radius * 1.75f, halo);
        canvas.drawCircle(cx, cy, radius * .905f, logo);
        if (progress < .80f) drawOrbit(canvas);
        if (progress > .18f && progress < .86f) {
            float phase = (progress - .18f) / .68f;
            sheenMatrix.setTranslate((phase - .5f) * 2.8f * radius, 0f);
            sheenMatrix.postRotate(-22f);
            sheenMatrix.postTranslate(cx, cy);
            sheen.getShader().setLocalMatrix(sheenMatrix);
            canvas.drawCircle(cx, cy, radius * .865f, sheen);
        }
        if (progress > ORBIT_END && progress < .96f) drawGlint(canvas);
        canvas.restore();
    }

    private void drawOrbit(Canvas canvas) {
        float lap = Math.min(1f, progress / ORBIT_END);
        float opacity = Math.min(1f, progress / .06f) * Math.min(1f, (.80f - progress) / .08f);
        float turn = 215f * (1f - lap) * (1f - lap);
        trailMatrix.setRotate(GLINT_ANGLE - turn, cx, cy);
        orbitLight.setLocalMatrix(trailMatrix);
        paintRing(canvas, rim, .086f, 175f * opacity);
        paintRing(canvas, rim + radius * .041f, .012f, 255f * opacity);
        trailMatrix.setRotate(GLINT_ANGLE + turn, cx, cy);
        orbitLight.setLocalMatrix(trailMatrix);
        paintRing(canvas, radius * .664f, .065f, 160f * opacity);
        paintRing(canvas, radius * .633f, .009f, 238f * opacity);
    }

    private void paintRing(Canvas canvas, float track, float width, float alpha) {
        trail.setStrokeWidth(radius * width);
        trail.setAlpha(Math.round(alpha));
        canvas.drawCircle(cx, cy, track, trail);
    }

    private void drawGlint(Canvas canvas) {
        float flash = Math.min((progress - ORBIT_END) / .025f, (.96f - progress) / .215f);
        float size = radius * (.10f + .34f * flash);
        bloom.setAlpha(Math.round(200f * flash));
        canvas.drawCircle(glintX, glintY, radius * .59f, bloom);

        canvas.save();
        canvas.translate(glintX, glintY);
        canvas.rotate(18f);
        canvas.scale(size, size);
        ray.setAlpha(Math.round(234f * flash));
        canvas.drawRect(-1.16f, -.018f, 1.16f, .018f, ray);
        glint.setColor(0xffc5deff);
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

}
