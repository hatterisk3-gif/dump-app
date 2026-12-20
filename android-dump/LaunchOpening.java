package dev.dumpapp.mobile;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.BlendMode;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;

/** Dramatic emergence from darkness with polished chrome reflections and radiant star glint. */
final class LaunchOpening extends View {
    private static final float GLINT_ANGLE = -45f;
    private static final float ORBIT_END = .32f;
    private final Paint sheen = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint halo = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint logo = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint bevel = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint trail = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint bloom = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ray = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path star = new Path();
    private final Matrix trailMatrix = new Matrix();
    private final Matrix sheenMatrix = new Matrix();
    private final Matrix bevelMatrix = new Matrix();
    private final Bitmap icon;
    private final ValueAnimator animation = ValueAnimator.ofFloat(0f, 1f);
    private final Runnable startAfterDraw = this::start;
    private final Runnable onFinished;
    private final AudioManager audio;
    private final int launchBg;
    private MediaPlayer launchPlayer;
    private boolean soundTriggered;
    private SweepGradient orbitLight;
    private SweepGradient bevelLight;
    private boolean firstDraw = true;
    private boolean started;
    private float cx, cy, radius, rim, glintX, glintY, progress;

    LaunchOpening(Context context, Runnable onFinished) {
        super(context);
        this.onFinished = onFinished;
        launchBg = context.getColor(R.color.launch_background);
        audio = context.getSystemService(AudioManager.class);
        if (soundEnabled()) {
            SharedPreferences prefs = context.getSharedPreferences("launch_sound", Context.MODE_PRIVATE);
            String preset = prefs.getString("preset", "piano_chord");
            float vol = Math.max(0f, Math.min(1f, prefs.getFloat("volume", 0.8f)));
            int resId = resolveSoundResId(preset);
            if (resId != 0 && vol > 0.01f) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();
                try {
                    launchPlayer = MediaPlayer.create(context, resId, attrs, AudioManager.AUDIO_SESSION_ID_GENERATE);
                    if (launchPlayer != null) {
                        float gain = vol * 0.88f;
                        launchPlayer.setVolume(gain, gain);
                        launchPlayer.setOnCompletionListener(mp -> releaseLaunchPlayer());
                        launchPlayer.setOnErrorListener((mp, what, extra) -> {
                            releaseLaunchPlayer();
                            return true;
                        });
                    }
                } catch (Exception ignored) {
                    releaseLaunchPlayer();
                }
            }
        }
        icon = BitmapFactory.decodeResource(getResources(), R.drawable.icon);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        setClickable(true);

        // Cool high-contrast chrome grade for stronger metallic luster on the badge.
        logo.setColorFilter(new ColorMatrixColorFilter(new ColorMatrix(new float[] {
                1.22f, 0f,    0f,    0f, -18f,
                0f,    1.28f, 0f,    0f, -16f,
                0f,    0f,    1.36f, 0f, -10f,
                0f,    0f,    0f,    1f,   0f
        })));
        bevel.setStyle(Paint.Style.STROKE);
        bevel.setBlendMode(BlendMode.SCREEN);
        glow.setBlendMode(BlendMode.SCREEN);
        halo.setBlendMode(BlendMode.SCREEN);
        bloom.setBlendMode(BlendMode.PLUS);
        ray.setBlendMode(BlendMode.PLUS);
        glint.setBlendMode(BlendMode.PLUS);
        trail.setStyle(Paint.Style.STROKE);
        ray.setShader(new LinearGradient(-1.65f, 0f, 1.65f, 0f,
                new int[] {0x0099ccff, 0xbbc8e4ff, 0xffffffff, 0xbbc8e4ff, 0x0099ccff},
                new float[] {0f, .32f, .5f, .68f, 1f}, Shader.TileMode.CLAMP));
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
            if (launchPlayer != null && !soundTriggered && progress >= .02f) {
                soundTriggered = true;
                if (progress < .15f && soundEnabled()) {
                    try {
                        launchPlayer.start();
                    } catch (Exception ignored) {
                        releaseLaunchPlayer();
                    }
                } else {
                    releaseLaunchPlayer();
                }
            }
            setAlpha(Math.min(1f, (1f - progress) / .24f));
            invalidate();
        });
        animation.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animator) {
                removeOpening();
            }
        });
    }

    private static float smoothstep(float e0, float e1, float x) {
        float t = Math.min(1f, Math.max(0f, (x - e0) / (e1 - e0)));
        return t * t * (3f - 2f * t);
    }

    static int resolveSoundResId(String preset) {
        if (preset == null) return R.raw.launch_piano_chord;
        switch (preset) {
            case "piano_chord": return R.raw.launch_piano_chord;
            case "harp_dawn": return R.raw.launch_harp_dawn;
            case "wood_marimba": return R.raw.launch_wood_marimba;
            case "crystal_jingle": return R.raw.launch_crystal_jingle;
            case "horizon_swell": return R.raw.launch_horizon_swell;
            case "soft_chime": return R.raw.launch_soft_chime;
            case "off": return 0;
            default: return R.raw.launch_piano_chord;
        }
    }

    private void releaseLaunchPlayer() {
        MediaPlayer mp = launchPlayer;
        launchPlayer = null;
        if (mp != null) {
            try {
                if (mp.isPlaying()) mp.stop();
            } catch (Exception ignored) { }
            try {
                mp.release();
            } catch (Exception ignored) { }
        }
    }

    private boolean soundEnabled() {
        return audio != null && audio.getRingerMode() == AudioManager.RINGER_MODE_NORMAL
                && audio.getStreamVolume(AudioManager.STREAM_MUSIC) > 0
                && !audio.isMusicActive();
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
        releaseLaunchPlayer();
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
        bevelLight = new SweepGradient(cx, cy,
                new int[] {0x00ffffff, 0xdeffffff, 0x00b0d8ff, 0x00000000,
                        0xb8dceeff, 0x00ffffff, 0x00000000, 0x00ffffff},
                new float[] {0f, .09f, .20f, .38f, .56f, .68f, .86f, 1f});
        bevel.setShader(bevelLight);
        sheen.setShader(new LinearGradient(-.48f * radius, 0f, .48f * radius, 0f,
                new int[] {0x00040812, 0x70040812, 0x00d4ecff, 0x74cce6ff, 0xf2ffffff,
                        0x70e8f8ff, 0x00d4ecff, 0x40ffffff, 0x00ffffff},
                new float[] {0f, .22f, .35f, .46f, .5f, .54f, .68f, .76f, 1f},
                Shader.TileMode.CLAMP));
        halo.setShader(new RadialGradient(cx, cy, radius * 2.05f,
                new int[] {0x008ec8ff, 0x7a88c4ff, 0x2e5890d8, 0x005890d8},
                new float[] {0f, .42f, .72f, 1f}, Shader.TileMode.CLAMP));
        glow.setShader(new RadialGradient(cx, cy, radius * 1.18f,
                new int[] {0xe0ffffff, 0x82c4e8ff, 0x266daaff, 0x006daaff},
                new float[] {0f, .36f, .72f, 1f}, Shader.TileMode.CLAMP));
        bloom.setShader(new RadialGradient(glintX, glintY, radius * .85f,
                new int[] {0xffffffff, 0xcce2f2ff, 0x589ac8ff, 0x009ac8ff},
                new float[] {0f, .20f, .52f, 1f}, Shader.TileMode.CLAMP));
    }

    @Override protected void onDraw(Canvas canvas) {
        if (firstDraw) {
            firstDraw = false;
            // Android 12+ normally starts this from the system splash's exit callback.
            if (!started) postDelayed(startAfterDraw, Build.VERSION.SDK_INT >= 31 ? 100 : 0);
        }
        if (radius <= 0f) return;

        // Smooth reveal from pitch obsidian darkness (#010205) to launch_background.
        float bgReveal = smoothstep(0f, .42f, progress);
        int br = Math.round(1f + (Color.red(launchBg) - 1f) * bgReveal);
        int bg = Math.round(2f + (Color.green(launchBg) - 2f) * bgReveal);
        int bb = Math.round(5f + (Color.blue(launchBg) - 5f) * bgReveal);
        canvas.drawColor(Color.rgb(br, bg, bb));

        float emerge = smoothstep(.02f, .24f, progress);
        float lift = 1f - (1f - progress) * (1f - progress);
        float glintRise = Math.min(1f, Math.max(0f, (progress - ORBIT_END) / .020f));
        float glintFade = Math.min(1f, Math.max(0f, (.98f - progress) / .640f));
        float flash = progress > ORBIT_END && progress < .98f ? Math.min(glintRise, glintFade) : 0f;
        float burst = flash * flash;
        float flashSoft = flash > 0f ? (float) Math.pow(flash, .75) : 0f;

        canvas.save();
        canvas.scale(.93f + .125f * lift, .93f + .125f * lift, cx, cy);

        halo.setAlpha(Math.round(255f * Math.min(1f, emerge * .55f + .45f * flashSoft)));
        canvas.drawCircle(cx, cy, radius * 2.05f, halo);

        logo.setAlpha(Math.round(255f * emerge));
        canvas.drawCircle(cx, cy, radius * .905f, logo);

        // Anisotropic metallic bevel catches the rim slightly ahead of the logo in darkness.
        float bevelAlpha = Math.min(1f, smoothstep(.005f, .18f, progress) * (.55f + .45f * flashSoft));
        bevelMatrix.setRotate(-35f + 60f * lift, cx, cy);
        bevelLight.setLocalMatrix(bevelMatrix);
        bevel.setStrokeWidth(radius * .048f);
        bevel.setAlpha(Math.round(185f * bevelAlpha));
        canvas.drawCircle(cx, cy, rim, bevel);
        bevel.setStrokeWidth(radius * .022f);
        bevel.setAlpha(Math.round(145f * bevelAlpha));
        canvas.drawCircle(cx, cy, radius * .664f, bevel);

        if (progress < .38f) drawOrbit(canvas);

        // Double-pass diagonal chrome sheen: crisp main sweep + softer lingering after-gleam.
        if (progress > .05f && progress < .36f) {
            float phase = (progress - .05f) / .31f;
            sheenMatrix.setTranslate((phase - .5f) * 2.8f * radius, 0f);
            sheenMatrix.postRotate(-22f);
            sheenMatrix.postTranslate(cx, cy);
            sheen.getShader().setLocalMatrix(sheenMatrix);
            sheen.setAlpha(245);
            canvas.drawCircle(cx, cy, radius * .865f, sheen);
        }
        if (progress > .34f && progress < .82f) {
            float phase = (progress - .34f) / .48f;
            sheenMatrix.setTranslate((phase - .5f) * 2.8f * radius, 0f);
            sheenMatrix.postRotate(-22f);
            sheenMatrix.postTranslate(cx, cy);
            sheen.getShader().setLocalMatrix(sheenMatrix);
            sheen.setAlpha(Math.round(140f * (1f - phase * .55f)));
            canvas.drawCircle(cx, cy, radius * .865f, sheen);
        }

        // Full-badge radiant specular glow surge peaking at the glint.
        float glowAlpha = emerge * .18f + .62f * burst + .24f * flashSoft;
        glow.setAlpha(Math.round(255f * Math.min(1f, glowAlpha)));
        canvas.drawCircle(cx, cy, radius * 1.18f, glow);

        if (flash > 0f) drawGlint(canvas, flash);
        canvas.restore();
    }

    private void drawOrbit(Canvas canvas) {
        float lap = Math.min(1f, progress / ORBIT_END);
        float opacity = Math.min(1f, progress / .04f) * Math.min(1f, (.38f - progress) / .06f);
        float turn = 215f * (1f - lap) * (1f - lap);
        trailMatrix.setRotate(GLINT_ANGLE - turn, cx, cy);
        orbitLight.setLocalMatrix(trailMatrix);
        paintRing(canvas, rim, .086f, 185f * opacity);
        paintRing(canvas, rim + radius * .041f, .012f, 255f * opacity);
        trailMatrix.setRotate(GLINT_ANGLE + turn, cx, cy);
        orbitLight.setLocalMatrix(trailMatrix);
        paintRing(canvas, radius * .664f, .065f, 170f * opacity);
        paintRing(canvas, radius * .633f, .009f, 248f * opacity);
    }

    private void paintRing(Canvas canvas, float track, float width, float alpha) {
        trail.setStrokeWidth(radius * width);
        trail.setAlpha(Math.round(alpha));
        canvas.drawCircle(cx, cy, track, trail);
    }

    private void drawGlint(Canvas canvas, float flash) {
        float linger = (float) Math.pow(flash, .72);
        float size = radius * (.12f + .44f * linger);
        bloom.setAlpha(Math.round(245f * linger));
        canvas.drawCircle(glintX, glintY, radius * .85f, bloom);

        canvas.save();
        canvas.translate(glintX, glintY);
        canvas.rotate(18f);
        canvas.scale(size, size);
        ray.setAlpha(Math.round(255f * linger));
        canvas.drawRect(-1.65f, -.020f, 1.65f, .020f, ray);
        glint.setColor(0xffd6ebff);
        glint.setAlpha(Math.round(245f * linger));
        canvas.drawPath(star, glint);
        canvas.rotate(45f);
        canvas.scale(.44f, .44f);
        canvas.drawPath(star, glint);
        canvas.restore();

        canvas.save();
        canvas.translate(glintX, glintY);
        canvas.rotate(18f);
        canvas.scale(size * .86f, size * .86f);
        glint.setColor(0xffffffff);
        glint.setAlpha(Math.round(255f * linger));
        canvas.drawPath(star, glint);
        canvas.restore();
    }

}
