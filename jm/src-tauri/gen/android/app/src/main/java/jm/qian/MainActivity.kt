package jm.qian

import android.content.ContentValues
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ActivityInfo
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.documentfile.provider.DocumentFile
import java.io.File
import java.nio.ByteBuffer

/**
 * Native side of the shell bridge exposed to the web layer as `window.JMShell`.
 *
 * Four responsibilities:
 *
 * 1. Keep the status/navigation bar icons in sync with the in-app theme.
 *    `tauri-plugin-edge-to-edge` derives them from the *system* night mode once,
 *    at plugin load, and exposes no command to change it later.
 *
 * 2. Handle the Android back gesture. Tauri's generated `TauriActivity` sets
 *    `handleBackNavigation = false` and registers no callback of its own, and
 *    since Android 15 predictive back is on by default — where the legacy
 *    `onKeyDown(KEYCODE_BACK)` route is not taken at all — an unhandled back
 *    press finishes the activity. Without the callback below, back drops the
 *    user out of the app from any page, the reader included.
 *
 * 3. Immersive reading: hide the system bars while a chapter is open, keep the
 *    screen awake, and optionally let the volume rocker turn pages.
 *
 * 4. Make "export to a directory of my choosing" work on Android. Anything
 *    outside the app's own folders is only writable through the Storage Access
 *    Framework, so the tree URI is captured with a system folder picker, its
 *    permission persisted, and files are streamed into it from a staged copy.
 *
 * The bridge is only reachable from the bundled frontend, which is the only
 * content this WebView loads.
 */
class MainActivity : TauriActivity() {
  private var webViewRef: WebView? = null
  private var playback: AcfanPlayback? = null
  private var pickDirLauncher: ActivityResultLauncher<Uri?>? = null

  /** Set from JS while a page wants to answer the back gesture itself. */
  @Volatile private var backInterception = false

  /** Set from JS while the reader has claimed the volume rocker. */
  @Volatile private var volumeKeyPaging = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    onBackPressedDispatcher.addCallback(
      this,
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          if (playback?.exitFullscreen() == true) return
          val view = webViewRef
          if (view == null) {
            finish()
            return
          }
          if (!backInterception) {
            goBackOrFinish(view)
            return
          }
          // Let the page decide first: it may be closing a menu or a sheet, in
          // which case the WebView history must not move.
          view.evaluateJavascript(CONSUME_BACK_JS) { result ->
            if (result != "true") goBackOrFinish(view)
          }
        }
      },
    )

    pickDirLauncher =
      registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
          try {
            contentResolver.takePersistableUriPermission(
              uri,
              Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
            )
            prefs().edit().putString(PREF_TREE_URI, uri.toString()).apply()
          } catch (e: Exception) {
            Log.w(TAG, "persist tree permission failed: $e")
          }
        }
        val arg = if (uri != null) "\"$uri\"" else "null"
        notifyJs("window.__jmShellOnDirPicked && window.__jmShellOnDirPicked($arg);")
      }
  }

  private fun goBackOrFinish(view: WebView) {
    if (view.canGoBack()) view.goBack() else finish()
  }

  /** Volume rocker as a page turn, while the reader has claimed it. */
  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    if (
      volumeKeyPaging &&
        (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)
    ) {
      val view = webViewRef
      if (view != null) {
        // Ignore auto-repeat: holding the key should not fly through a chapter.
        // (Android's KeyEvent has repeatCount, not a `repeat` flag.)
        if ((event?.repeatCount ?: 0) > 0) return true
        // Up = previous page, down = next page, as in every other reader.
        val delta = if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) -1 else 1
        view.post {
          view.evaluateJavascript("window.__jmVolumeKey && window.__jmVolumeKey($delta)", null)
        }
        return true
      }
    }
    return super.onKeyDown(keyCode, event)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    webViewRef = webView
    webView.addJavascriptInterface(ShellBridge(), "JMShell")
  }

  override fun onPause() {
    playback?.pause()
    super.onPause()
  }

  override fun onDestroy() {
    playback?.release()
    playback = null
    webViewRef = null
    super.onDestroy()
  }

  private fun prefs(): SharedPreferences = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

  private fun notifyJs(script: String) {
    val view = webViewRef ?: return
    view.post { view.evaluateJavascript(script, null) }
  }

  inner class ShellBridge {
    @JavascriptInterface
    fun openVideo(id: Int, url: String, proxy: String, title: String, options: String) {
      runOnUiThread {
        if (isFinishing || isDestroyed) return@runOnUiThread
        playback?.release()
        playback = null
        try {
          val session = AcfanPlayback(this@MainActivity, id, ::setImmersive, { episode, fullscreen ->
            notifyJs("window.__jmVideoEpisode?.($id, ${org.json.JSONObject.quote(episode)}, $fullscreen)")
          }) { message ->
            if (playback?.id == id) {
              playback?.release()
              playback = null
              notifyJs("window.__jmVideoError?.($id, ${org.json.JSONObject.quote(message)})")
            }
          }
          playback = session
          session.start(url, proxy, title, org.json.JSONObject(options))
        } catch (e: Exception) {
          playback?.release()
          playback = null
          val reason = if (proxy.isNotEmpty() && e is IllegalArgumentException) "请检查代理协议、地址和端口" else "原生播放器初始化失败"
          notifyJs("window.__jmVideoError?.($id, '$reason')")
        }
      }
    }

    @JavascriptInterface
    fun positionVideo(id: Int, x: Int, y: Int, width: Int, height: Int) {
      runOnUiThread {
        val view = webViewRef ?: return@runOnUiThread
        playback?.takeIf { it.id == id }?.position(view, x, y, width, height)
      }
    }

    @JavascriptInterface
    fun closeVideo(id: Int) {
      runOnUiThread {
        if (playback?.id == id) {
          playback?.release()
          playback = null
        }
      }
    }

    // ---- Theme -----------------------------------------------------------

    @JavascriptInterface
    fun setDarkSystemBars(dark: Boolean) {
      runOnUiThread {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        // Light bars means dark icons. Same API the edge-to-edge plugin uses
        // once at startup from the system night mode.
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
      }
    }

    // ---- Reading experience ---------------------------------------------

    /**
     * Hides both system bars for a full-bleed reader. The transient-bars
     * behaviour keeps them reachable with an edge swipe, and the edge-to-edge
     * plugin reports zero insets while they are hidden, so the safe-area
     * padding collapses with them.
     */
    @JavascriptInterface
    fun setImmersive(enabled: Boolean) {
      runOnUiThread {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior =
          WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (enabled) {
          controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
          controller.show(WindowInsetsCompat.Type.systemBars())
        }
      }
    }

    /** Force landscape for fullscreen video; restore portrait when leaving. */
    @JavascriptInterface
    fun setLandscape(enabled: Boolean) {
      runOnUiThread {
        requestedOrientation = if (enabled) {
          ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
          ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
      }
    }

    /** Without this Android dims the panel in the middle of a page. */
    @JavascriptInterface
    fun setKeepScreenOn(enabled: Boolean) {
      runOnUiThread {
        if (enabled) {
          window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
          window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
      }
    }

    /** Claim (or hand back) the volume rocker for page turns. */
    @JavascriptInterface
    fun setVolumeKeyPaging(enabled: Boolean) {
      volumeKeyPaging = enabled
    }

    /**
     * Told by `registerBackHandler` whether any page currently wants to answer
     * the back gesture. While nothing is registered the native side is the only
     * decider, which keeps the common case free of a JS round trip.
     */
    @JavascriptInterface
    fun setBackInterception(enabled: Boolean) {
      backInterception = enabled
    }

    // ---- Export destination ---------------------------------------------

    /**
     * Always-writable location that needs no permission and is still reachable
     * from a file manager: `Android/data/<pkg>/files/JM`.
     */
    @JavascriptInterface
    fun defaultExportDir(): String {
      val dir = File(getExternalFilesDir(null), "JM")
      if (!dir.exists()) dir.mkdirs()
      return dir.absolutePath
    }

    /** Tree URI of the folder the user picked, or null. */
    @JavascriptInterface
    fun savedExportDir(): String? = prefs().getString(PREF_TREE_URI, null)

    /** Human readable name of the picked folder, or empty. */
    @JavascriptInterface
    fun savedExportDirLabel(): String {
      val uri = prefs().getString(PREF_TREE_URI, null) ?: return ""
      return try {
        DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(uri))?.name ?: ""
      } catch (e: Exception) {
        ""
      }
    }

    /** Opens the system folder picker; the result arrives via a JS callback. */
    @JavascriptInterface
    fun pickExportDir() {
      runOnUiThread {
        try {
          pickDirLauncher?.launch(null)
        } catch (e: Exception) {
          Log.w(TAG, "launch folder picker failed: $e")
          notifyJs("window.__jmShellOnDirPicked && window.__jmShellOnDirPicked(null);")
        }
      }
    }

    @JavascriptInterface
    fun clearExportDir(): Boolean {
      val uri = prefs().getString(PREF_TREE_URI, null) ?: return true
      return try {
        contentResolver.releasePersistableUriPermission(
          Uri.parse(uri),
          Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
        )
        prefs().edit().remove(PREF_TREE_URI).apply()
        true
      } catch (e: Exception) {
        Log.w(TAG, "release tree permission failed: $e")
        prefs().edit().remove(PREF_TREE_URI).apply()
        false
      }
    }

    /**
     * Streams `sourcePath` into the picked folder at `relativePath`
     * (e.g. `漫画名/001-第一话/0001.jpg`), creating directories as needed.
     * Returns an empty string on success, otherwise an error message.
     */
    @JavascriptInterface
    fun copyToTree(relativePath: String, sourcePath: String): String {
      val uriString = prefs().getString(PREF_TREE_URI, null) ?: return "未选择导出目录"
      val parts = relativePath.split('/').filter { it.isNotBlank() }
      if (parts.isEmpty()) return "路径无效"
      val source = File(sourcePath)
      if (!source.isFile) return "源文件不存在"

      return try {
        val tree = DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(uriString))
          ?: return "无法访问所选目录"
        var dir = tree
        for (i in 0 until parts.size - 1) {
          val name = parts[i]
          dir = dir.findFile(name) ?: dir.createDirectory(name)
            ?: return "创建目录失败：$name"
        }
        val fileName = parts.last()
        // Overwrite a previous export of the same file.
        dir.findFile(fileName)?.delete()
        val target = dir.createFile(mimeOf(fileName), fileName)
          ?: return "创建文件失败：$fileName"
        contentResolver.openOutputStream(target.uri)?.use { output ->
          source.inputStream().use { input -> input.copyTo(output, 64 * 1024) }
        } ?: return "无法写入：$fileName"
        ""
      } catch (e: Exception) {
        Log.w(TAG, "copyToTree failed: $e")
        e.toString()
      }
    }

    /**
     * Copies a finished video from the app cache into the phone's public
     * Downloads/JM folder. TS streams are remuxed to MP4 when MediaMuxer can
     * handle the codecs; otherwise the original file is kept as a fallback.
     */
    @JavascriptInterface
    fun saveToDownloads(sourcePath: String, fileName: String, mime: String): String {
      val source = File(sourcePath)
      if (!source.isFile) return "ERR:源文件不存在"
      val safeName = sanitizeDownloadName(fileName)
      var payload = source
      var finalName = safeName
      var finalMime = mime.ifBlank { "video/mp2t" }
      var remuxed: File? = null
      if (source.name.endsWith(".ts", ignoreCase = true)) {
        val candidate = File(cacheDir, "acfan-remux-${System.currentTimeMillis()}.mp4")
        if (remuxToMp4(source, candidate)) {
          remuxed = candidate
          payload = candidate
          finalName = safeName.substringBeforeLast('.', safeName) + ".mp4"
          finalMime = "video/mp4"
        }
      }
      return try {
        saveToPublicDownloads(payload, finalName, finalMime)
      } finally {
        remuxed?.delete()
      }
    }

    @JavascriptInterface
    fun openDownload(path: String): Boolean {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !path.startsWith("Download/JM/")) return false
      val name = path.removePrefix("Download/JM/")
      if (name != sanitizeDownloadName(name) || name.substringAfterLast('.').lowercase() !in setOf("mp4", "ts")) return false
      val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
      return try {
        val uri = contentResolver.query(collection, arrayOf("_id"),
          "relative_path = ? AND _display_name = ? AND mime_type LIKE 'video/%' AND is_pending = 0",
          arrayOf("Download/JM/", name), "_id DESC")?.use { cursor ->
          if (!cursor.moveToFirst()) return false
          android.content.ContentUris.withAppendedId(collection, cursor.getLong(0))
        } ?: return false
        startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "video/*")
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        true
      } catch (_: Exception) { false }
    }

    private fun sanitizeDownloadName(fileName: String): String =
      fileName
        .replace('/', '_')
        .replace('\\', '_')
        .trim()
        .ifBlank { "acfan-video.mp4" }

    private fun saveToPublicDownloads(source: File, safeName: String, mime: String): String {
      return try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/JM")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
          }
          val resolver = contentResolver
          val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: return "ERR:无法创建下载文件"
          try {
            resolver.openOutputStream(uri)?.use { output ->
              source.inputStream().use { input -> input.copyTo(output, 64 * 1024) }
            } ?: return "ERR:无法写入下载文件"
            val finished = ContentValues().apply {
              put(MediaStore.MediaColumns.IS_PENDING, 0)
            }
            resolver.update(uri, finished, null, null)
            val actualName = resolver.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use {
              if (it.moveToFirst()) it.getString(0) else null
            } ?: safeName
            "Download/JM/$actualName"
          } catch (e: Exception) {
            resolver.delete(uri, null, null)
            Log.w(TAG, "saveToDownloads failed: $e")
            "ERR:${e.message ?: "保存失败"}"
          }
        } else {
          val publicDir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            "JM",
          )
          try {
            if (!publicDir.exists()) publicDir.mkdirs()
            val target = File(publicDir, safeName)
            source.inputStream().use { input ->
              target.outputStream().use { output -> input.copyTo(output, 64 * 1024) }
            }
            target.absolutePath
          } catch (e: Exception) {
            val fallbackDir = File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "JM")
            if (!fallbackDir.exists()) fallbackDir.mkdirs()
            val target = File(fallbackDir, safeName)
            source.inputStream().use { input ->
              target.outputStream().use { output -> input.copyTo(output, 64 * 1024) }
            }
            target.absolutePath
          }
        }
      } catch (e: Exception) {
        Log.w(TAG, "saveToDownloads failed: $e")
        "ERR:${e.message ?: "保存失败"}"
      }
    }

    /** Best-effort TS -> MP4 remux using Android's own MediaExtractor/MediaMuxer. */
    private fun remuxToMp4(source: File, target: File): Boolean {
      val extractor = MediaExtractor()
      var muxer: MediaMuxer? = null
      return try {
        extractor.setDataSource(source.absolutePath)
        val mux = MediaMuxer(target.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        muxer = mux
        val trackMap = HashMap<Int, Int>()
        for (i in 0 until extractor.trackCount) {
          val format = extractor.getTrackFormat(i)
          val trackMime = format.getString(MediaFormat.KEY_MIME) ?: continue
          if (trackMime.startsWith("video/") || trackMime.startsWith("audio/")) {
            extractor.selectTrack(i)
            trackMap[i] = mux.addTrack(format)
          }
        }
        if (trackMap.isEmpty()) return false
        mux.start()
        val buffer = ByteBuffer.allocate(1 shl 20)
        val info = MediaCodec.BufferInfo()
        while (true) {
          val size = extractor.readSampleData(buffer, 0)
          if (size < 0) break
          val outTrack = trackMap[extractor.sampleTrackIndex]
          if (outTrack != null) {
            info.offset = 0
            info.size = size
            info.presentationTimeUs = extractor.sampleTime
            info.flags = extractor.sampleFlags
            mux.writeSampleData(outTrack, buffer, info)
          }
          extractor.advance()
        }
        mux.stop()
        true
      } catch (e: Exception) {
        Log.w(TAG, "remux ts to mp4 failed: $e")
        try { target.delete() } catch (_: Exception) {}
        false
      } finally {
        try { muxer?.release() } catch (_: Exception) {}
        try { extractor.release() } catch (_: Exception) {}
      }
    }

    /** Whether the persisted grant still resolves to a usable folder. */
    @JavascriptInterface
    fun exportDirWritable(): Boolean {
      val uriString = prefs().getString(PREF_TREE_URI, null) ?: return false
      return try {
        DocumentFile.fromTreeUri(this@MainActivity, Uri.parse(uriString))?.canWrite() == true
      } catch (e: Exception) {
        false
      }
    }
  }

  private fun mimeOf(name: String): String =
    when (name.substringAfterLast('.', "").lowercase()) {
      "pdf" -> "application/pdf"
      "png" -> "image/png"
      "webp" -> "image/webp"
      "gif" -> "image/gif"
      "txt" -> "text/plain"
      "json" -> "application/json"
      "zip" -> "application/zip"
      else -> "image/jpeg"
    }

  companion object {
    private const val TAG = "jm-shell"
    private const val PREFS_NAME = "jm_shell_prefs"
    private const val PREF_TREE_URI = "export_tree_uri"

    /** Answers the back gesture; see `src/platform/shell.ts`. */
    private const val CONSUME_BACK_JS =
      "(function(){try{return !!(window.__jmConsumeBack&&window.__jmConsumeBack())}catch(e){return false}})()"
  }
}
