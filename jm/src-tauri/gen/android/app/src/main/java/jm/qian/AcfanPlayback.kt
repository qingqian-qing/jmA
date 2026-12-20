package jm.qian

import android.app.Activity
import android.content.pm.ActivityInfo
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.ScaleGestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.media.AudioManager
import android.app.AlertDialog
import android.content.Context
import android.provider.Settings
import androidx.media3.ui.AspectRatioFrameLayout
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.roundToInt
import android.view.View
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import android.widget.TextView
import okhttp3.OkHttpClient
import java.net.InetSocketAddress
import java.net.Proxy
import java.util.concurrent.TimeUnit
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.ui.PlayerView

/** A single TextureView and decoder survive both rotation and inline/fullscreen changes. */
@UnstableApi
internal class AcfanPlayback(
  private val activity: Activity,
  val id: Int,
  private val immersive: (Boolean) -> Unit,
  private val selectEpisode: (String, Boolean) -> Unit,
  private val fail: (String) -> Unit,
) : Player.Listener {
  private val host = activity.findViewById<FrameLayout>(android.R.id.content)
  private val view = activity.layoutInflater.inflate(R.layout.acfan_player, host, false) as PlayerView
  private val handler = Handler(Looper.getMainLooper())
  private val player = ExoPlayer.Builder(activity, DefaultRenderersFactory(activity).setEnableDecoderFallback(true)).build()
  private var inline = FrameLayout.LayoutParams(1, 1)
  private var full = false
  private var closed = false
  private val originalOrientation = activity.requestedOrientation
  private var rendered = false
  private val timeout = Runnable { error(if (rendered) "分片缓冲超时，请换线路" else "首帧加载超时，请重试或换线路") }

  private val progress = activity.getSharedPreferences("videoResume", Context.MODE_PRIVATE)
  private var resumeKey = ""
  private var options = JSONObject()
  private var episodeIds = emptyList<String>()
  private var episodeTitles = emptyList<String>()
  private var menu: AlertDialog? = null
  private var locked = false
  private var webView: WebView? = null
  private val originalBrightness = activity.window.attributes.screenBrightness
  private val audio = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val density = activity.resources.displayMetrics.density
  private fun dp(value: Int) = (density * value).roundToInt()
  private fun label() = TextView(activity).apply {
    setBackgroundResource(R.drawable.acfan_glass)
    setTextColor(android.graphics.Color.WHITE)
    textSize = 14f
    setPadding(dp(16), dp(12), dp(16), dp(12))
    visibility = View.GONE
  }
  private val hud = label()
  private val unlock = label()
  private val hideHud = Runnable { hud.visibility = View.GONE }
  private val hideUnlock = Runnable { unlock.visibility = View.GONE }
  private val saveTimer = object : Runnable {
    override fun run() {
      if (closed) return
      savePosition()
      handler.postDelayed(this, 10000)
    }
  }

  fun start(url: String, proxy: String, title: String, config: JSONObject) {
    options = config
    val uri = Uri.parse(url)
    val hostName = uri.host.orEmpty().lowercase()
    require(uri.scheme == "https" && uri.userInfo == null && uri.path == "/api/v2/m3u8/play" &&
      (hostName.endsWith(".work") || hostName.endsWith(".acfan.com") || hostName == "acfan.com"))
    val client = OkHttpClient.Builder()
      .connectTimeout(8, TimeUnit.SECONDS).readTimeout(12, TimeUnit.SECONDS)
      .followSslRedirects(false)
    if (proxy.isNotBlank()) {
      val endpoint = Uri.parse(proxy)
      val type = when (endpoint.scheme?.lowercase()) {
        "http" -> Proxy.Type.HTTP
        "socks5", "socks5h" -> Proxy.Type.SOCKS
        else -> throw IllegalArgumentException()
      }
      require(endpoint.userInfo == null && endpoint.port in 1..65535)
      val address = InetSocketAddress.createUnresolved(requireNotNull(endpoint.host), endpoint.port)
      client.proxy(Proxy(type, address))
    }
    val http = OkHttpDataSource.Factory(client.build())
      .setUserAgent(WebSettings.getDefaultUserAgent(activity))
      .setDefaultRequestProperties(mapOf("Referer" to "https://${uri.authority}/"))
    // Signed endpoints don't end in .m3u8. Force the HLS parser, including AES-128 keys.
    val item = MediaItem.Builder().setUri(uri).setMimeType(MimeTypes.APPLICATION_M3U8).build()
    view.visibility = View.INVISIBLE
    host.addView(view, inline)
    view.player = player
    view.findViewById<TextView>(R.id.video_title).text = title
    setupControls()
    setupGestures()
    player.setAudioAttributes(AudioAttributes.DEFAULT, true)
    player.setHandleAudioBecomingNoisy(true)
    player.addListener(this)
    player.setMediaSource(HlsMediaSource.Factory(http).createMediaSource(item))
    val key = options.optString("mediaKey")
    if (key.isNotBlank() && options.optBoolean("rememberProgress", true)) {
      resumeKey = options.optString("scope") + ":" + key
      val saved = progress.getLong(resumeKey, 0)
      if (saved > 0) player.seekTo(saved)
      handler.postDelayed(saveTimer, 10000)
    }
    player.prepare()
    player.playWhenReady = options.optBoolean("autoPlay", true)
    armTimeout()
  }

  private fun savePosition() {
    if (resumeKey.isBlank() || !rendered || player.duration <= 0) return
    val pos = player.currentPosition
    val edit = progress.edit()
    if (pos < 3000 || player.duration - pos < 5000 || player.playbackState == Player.STATE_ENDED) {
      edit.remove(resumeKey)
    } else edit.putLong(resumeKey, pos)
    edit.apply()
  }

  private fun hint(message: String, persistent: Boolean = false) {
    handler.removeCallbacks(hideHud)
    hud.text = message
    hud.visibility = View.VISIBLE
    if (!persistent) handler.postDelayed(hideHud, 1000)
  }

  private fun showMenu(title: String, items: List<String>, current: Int, choose: (Int) -> Unit) {
    menu?.dismiss()
    menu = AlertDialog.Builder(activity, android.R.style.Theme_Material_Dialog_Alert)
      .setTitle(title).setSingleChoiceItems(items.toTypedArray(), current) { dialog, index ->
        dialog.dismiss()
        choose(index)
      }.setOnDismissListener { if (full && !closed) immersive(true) }.show()
  }

  private fun setLocked(value: Boolean) {
    locked = value
    view.useController = !locked
    unlock.visibility = if (locked) View.VISIBLE else View.GONE
    handler.removeCallbacks(hideUnlock)
    if (locked) handler.postDelayed(hideUnlock, 2500) else view.showController()
  }

  private fun setupControls() {
    view.addView(hud, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
    unlock.text = "解锁"
    view.addView(unlock, FrameLayout.LayoutParams(-2, -2, Gravity.END or Gravity.CENTER_VERTICAL).apply { marginEnd = dp(24) })
    unlock.setOnClickListener { setLocked(false) }
    view.findViewById<View>(R.id.video_lock).setOnClickListener { setLocked(true) }
    view.findViewById<View>(R.id.video_back).setOnClickListener { exitFullscreen() }
    view.findViewById<View>(androidx.media3.ui.R.id.exo_repeat_toggle).visibility = View.GONE
    view.setFullscreenButtonClickListener { enabled -> setFullscreen(enabled) }
    val speed = view.findViewById<TextView>(R.id.video_speed)
    val speeds = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f, 2.5f, 3f)
    player.setPlaybackSpeed(options.optDouble("speed", 1.0).toFloat().coerceIn(0.5f, 3f))
    onPlaybackParametersChanged(player.playbackParameters)
    speed.setOnClickListener {
      showMenu("播放速度", speeds.map { speedText(it) }, speeds.indexOf(player.playbackParameters.speed)) {
        player.setPlaybackSpeed(speeds[it])
      }
    }
    val aspect = view.findViewById<TextView>(R.id.video_aspect)
    val ratios = listOf(AspectRatioFrameLayout.RESIZE_MODE_FIT, AspectRatioFrameLayout.RESIZE_MODE_ZOOM, AspectRatioFrameLayout.RESIZE_MODE_FILL)
    val labels = listOf("适应", "裁切", "拉伸")
    fun applyRatio(i: Int) {
      aspect.text = labels[i]
      view.resizeMode = ratios[i]
      view.videoSurfaceView?.apply { scaleX = 1f; scaleY = 1f }
    }
    applyRatio(listOf("fit", "zoom", "fill").indexOf(options.optString("resizeMode")).coerceAtLeast(0))
    aspect.setOnClickListener { showMenu("画面比例", labels, ratios.indexOf(view.resizeMode), ::applyRatio) }
    val entries = options.optJSONArray("episodes") ?: return
    val episodes = (0 until entries.length()).mapNotNull { entries.optJSONObject(it) }.filter { it.optString("id").isNotEmpty() }
    if (episodes.size < 2) return
    episodeIds = episodes.map { it.optString("id") }
    episodeTitles = episodes.mapIndexed { i, item -> item.optString("title").ifBlank { "第 "+(i+1)+" 集" } }
    val index = episodeIds.indexOf(options.optString("mediaKey"))
    view.findViewById<View>(R.id.video_episodes).apply {
      visibility = View.VISIBLE
      setOnClickListener { showMenu("选集", episodeTitles, index) { if (it != index) selectEpisode(episodeIds[it], full) } }
    }
    view.findViewById<View>(R.id.video_next).setOnClickListener {
      if (index in 0 until episodeIds.lastIndex) selectEpisode(episodeIds[index + 1], full)
    }
  }

  private fun speedText(rate: Float) = rate.toString().removeSuffix(".0") + "×"
  override fun onPlaybackParametersChanged(parameters: androidx.media3.common.PlaybackParameters) {
    view.findViewById<TextView>(R.id.video_speed).text = if (parameters.speed == 1f) "倍速" else speedText(parameters.speed)
  }

  private fun clock(ms: Long): String = "%02d:%02d".format(ms / 60000, ms / 1000 % 60)
  private enum class Drag { IDLE, SEEK, LIGHT, SOUND, PAGE, HOLD, PINCH, IGNORE }
  private var drag = Drag.IDLE
  private var normalSpeed = 1f
  private val hold = Runnable {
    if (drag == Drag.IDLE && !locked && player.isPlaying) {
      normalSpeed = player.playbackParameters.speed
      drag = Drag.HOLD
      val rate = options.optDouble("longPressSpeed", 2.0).toFloat().coerceIn(0.5f, 3f)
      player.setPlaybackSpeed(rate)
      hint("▶▶  " + speedText(rate) + "  松手恢复", true)
    }
  }
  private fun stopHold() {
    handler.removeCallbacks(hold)
    if (drag == Drag.HOLD) {
      player.setPlaybackSpeed(normalSpeed)
      hud.visibility = View.GONE
      drag = Drag.IGNORE
    }
  }
  private fun setupGestures() {
    val enabled = options.optBoolean("gestures", true)
    val scale = ScaleGestureDetector(activity, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
      override fun onScale(detector: ScaleGestureDetector): Boolean {
        val texture = view.videoSurfaceView ?: return false
        texture.scaleX = (texture.scaleX * detector.scaleFactor).coerceIn(1f, 2.5f)
        texture.scaleY = texture.scaleX
        hint("缩放 "+(texture.scaleX * 100).roundToInt()+"%")
        return true
      }
    }).apply { isQuickScaleEnabled = false }
    val slop = ViewConfiguration.get(activity).scaledTouchSlop
    var x = 0f
    var y = 0f
    var lastY = 0f
    var start = 0L
    var target = 0L
    var light = 0f
    var volume = 0
    val stream = AudioManager.STREAM_MUSIC
    val max = audio.getStreamMaxVolume(stream).coerceAtLeast(1)
    var lastTap = 0L
    var lastX = 0f
    var lastTapY = 0f
    val single = Runnable { if (!locked && !closed) view.performClick() }
    view.setOnTouchListener { _, e ->
      if (locked) {
        if (e.actionMasked == MotionEvent.ACTION_DOWN) {
          unlock.visibility = View.VISIBLE
          handler.removeCallbacks(hideUnlock)
          handler.postDelayed(hideUnlock, 2500)
        }
        return@setOnTouchListener true
      }
      if (enabled) scale.onTouchEvent(e)
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          drag = Drag.IDLE
          x = e.rawX; y = e.rawY; lastY = y
          start = player.currentPosition; target = start
          if (enabled) handler.postDelayed(hold, 400)
        }
        MotionEvent.ACTION_POINTER_DOWN -> {
          stopHold()
          handler.removeCallbacks(single)
          lastTap = 0L
          hud.visibility = View.GONE
          drag = Drag.PINCH
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = e.rawX - x
          val dy = y - e.rawY
          if (drag == Drag.IDLE && maxOf(abs(dx), abs(dy)) > slop) {
            stopHold()
            drag = when {
              !full && abs(dy) >= abs(dx) * 0.8f -> Drag.PAGE
              abs(dx) > abs(dy) -> if (enabled && player.duration > 0) Drag.SEEK else Drag.IGNORE
              !enabled -> Drag.IGNORE
              e.x < view.width / 2 -> Drag.LIGHT
              else -> Drag.SOUND
            }
            if (drag == Drag.LIGHT) {
              light = activity.window.attributes.screenBrightness
              if (light < 0) light = Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128) / 255f
            }
            if (drag == Drag.SOUND) volume = audio.getStreamVolume(stream)
          }
          val change = dy / view.height.coerceAtLeast(1) * 1.4f
          when (drag) {
            Drag.PAGE -> {
              val delta = (lastY - e.rawY) / density
              webView?.evaluateJavascript("window.__jmVideoScroll?.($id,$delta)", null)
              lastY = e.rawY
            }
            Drag.SEEK -> {
              target = (start + (dx / view.width.coerceAtLeast(1) * player.duration.coerceIn(0L, 120000L)).toLong()).coerceIn(0L, player.duration.coerceAtLeast(0L))
              hint(clock(target) + "  /  " + clock(player.duration.coerceAtLeast(0L)), true)
            }
            Drag.LIGHT -> {
              val value = (light + change).coerceIn(0.01f, 1f)
              activity.window.attributes = activity.window.attributes.apply { screenBrightness = value }
              hint("亮度  " + (value * 100).roundToInt() + "%", true)
            }
            Drag.SOUND -> {
              val value = (volume + change * max).roundToInt().coerceIn(0, max)
              try {
                audio.setStreamVolume(stream, value, 0)
                hint("音量  " + audio.getStreamVolume(stream) * 100 / max + "%", true)
              } catch (_: SecurityException) { hint("请使用音量键") }
            }
            else -> Unit
          }
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          stopHold()
          if (e.actionMasked == MotionEvent.ACTION_UP) {
            if (drag == Drag.SEEK) player.seekTo(target)
            if (drag == Drag.IDLE) {
              if (enabled && lastTap != 0L && e.eventTime - lastTap < 280 && abs(lastX - x) < dp(64) && abs(lastTapY - y) < dp(64)) {
                handler.removeCallbacks(single)
                lastTap = 0L
                val step = options.optInt("doubleTapSeek", 10).coerceIn(5, 60)
                if (e.x < view.width / 3 || e.x > view.width * 2 / 3) {
                  if (player.duration <= 0) return@setOnTouchListener true
                  val forward = e.x > view.width / 2
                  player.seekTo((player.currentPosition + (if (forward) step else -step) * 1000L).coerceIn(0L, player.duration.coerceAtLeast(0L)))
                  hint((if (forward) "快进 " else "后退 ") + step + " 秒")
                } else if (player.playWhenReady) player.pause() else player.play()
              } else {
                lastX = x; lastTapY = y; lastTap = e.eventTime
                handler.postDelayed(single, if (enabled) 280L else 0L)
              }
            }
          }
          if (drag == Drag.SEEK || drag == Drag.LIGHT || drag == Drag.SOUND) handler.postDelayed(hideHud, 450)
          drag = Drag.IDLE
        }
      }
      true
    }
  }

  fun position(web: WebView, x: Int, y: Int, width: Int, height: Int) {
    webView = web
    val origin = IntArray(2)
    val parent = IntArray(2)
    web.getLocationInWindow(origin)
    host.getLocationInWindow(parent)
    inline = FrameLayout.LayoutParams(width.coerceAtLeast(1), height.coerceAtLeast(1)).apply {
      leftMargin = origin[0] - parent[0] + x
      topMargin = origin[1] - parent[1] + y
    }
    if (!full) showInline()
    if (inline.width > 1 && inline.height > 1 && options.remove("fullscreen") == true) setFullscreen(true)
  }

  private fun showInline() {
    view.layoutParams = inline
    view.visibility = if (inline.width > 1 && inline.height > 1) View.VISIBLE else View.INVISIBLE
  }

  private fun setFullscreen(enabled: Boolean) {
    if (full == enabled) return
    stopHold()
    if (locked) setLocked(false)
    full = enabled
    val visible = if (enabled) View.VISIBLE else View.GONE
    listOf(R.id.video_back, R.id.video_lock, R.id.video_clock).forEach { view.findViewById<View>(it).visibility = visible }
    val index = episodeIds.indexOf(options.optString("mediaKey"))
    view.findViewById<View>(R.id.video_next).visibility = if (enabled && index in 0 until episodeIds.lastIndex) View.VISIBLE else View.GONE
    view.findViewById<View>(androidx.media3.ui.R.id.exo_repeat_toggle).visibility = visible
    if (!enabled) activity.window.attributes = activity.window.attributes.apply { screenBrightness = originalBrightness }
    val side = if (enabled) dp(32) else dp(8)
    view.findViewById<View>(R.id.video_top).setPadding(side, 0, side, dp(8))
    view.findViewById<View>(androidx.media3.ui.R.id.exo_bottom_bar).setPadding(side, 0, side, dp(4))
    view.videoSurfaceView?.apply { scaleX = 1f; scaleY = 1f }
    view.setFullscreenButtonState(enabled)
    if (enabled) view.layoutParams = FrameLayout.LayoutParams(-1, -1) else showInline()
    immersive(enabled)
    activity.requestedOrientation = if (enabled) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else originalOrientation
  }

  fun exitFullscreen(): Boolean {
    if (locked && !closed) { setLocked(false); return true }
    if (!full) return false
    setFullscreen(false)
    return true
  }

  private fun armTimeout() {
    handler.removeCallbacks(timeout)
    if (player.playWhenReady && player.playbackState != Player.STATE_ENDED && (!rendered || player.playbackState == Player.STATE_BUFFERING)) {
      handler.postDelayed(timeout, 25000)
    }
  }

  override fun onRenderedFirstFrame() {
    rendered = true
    armTimeout()
  }

  override fun onPlaybackStateChanged(playbackState: Int) = armTimeout()
  override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = armTimeout()
  override fun onIsPlayingChanged(isPlaying: Boolean) { view.keepScreenOn = isPlaying }

  override fun onPlayerError(error: PlaybackException) {
    val http = generateSequence<Throwable>(error) { it.cause }
      .filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()
    val stage = if (rendered) "视频分片" else "播放清单或首段"
    this.error(when (http?.responseCode) {
      401, 403 -> "播放授权失效，请重新获取地址"
      null -> "$stage：${error.errorCodeName}"
      else -> "$stage：HTTP ${http.responseCode}"
    })
  }

  private fun error(message: String) {
    handler.post { if (!closed) fail(message) }
  }

  fun pause() { stopHold(); savePosition(); player.pause() }

  fun release() {
    savePosition()
    menu?.dismiss()
    closed = true
    exitFullscreen()
    handler.removeCallbacksAndMessages(null)
    player.removeListener(this)
    view.player = null
    host.removeView(view)
    player.release()
  }
}
