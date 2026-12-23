package expo.modules.livetimernotification

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Módulo nativo local para exibir uma contagem regressiva REAL na barra de notificações do Android.
 *
 * Usa `setUsesChronometer(true)` + `setChronometerCountDown(true)` do próprio Android:
 * o sistema operacional atualiza os segundos (00:42 -> 00:41 -> 00:40...) diretamente na barra,
 * sem gastar bateria e sem depender do JavaScript ficar acordado em segundo plano!
 */
class LiveTimerNotificationModule : Module() {
  private val channelId = "pulse-timer-live-countdown-v1"
  private val notificationId = 41023

  override fun definition() = ModuleDefinition {
    Name("LiveTimerNotification")

    AsyncFunction("showCountdown") {
        title: String,
        body: String,
        subText: String,
        endAtMs: Double,
        colorHex: String ->
      val context = appContext.reactContext ?: return@AsyncFunction false
      val manager =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
          ?: return@AsyncFunction false

      ensureChannel(manager)

      val endAtLong = endAtMs.toLong()
      val remainingMs = (endAtLong - System.currentTimeMillis()).coerceAtLeast(1000L)
      val smallIcon = resolveSmallIcon(context)
      val parsedColor = parseSafeColor(colorHex)

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val pendingIntent = if (launchIntent != null) {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
          PendingIntent.FLAG_UPDATE_CURRENT
        }
        PendingIntent.getActivity(context, notificationId, launchIntent, flags)
      } else {
        null
      }

      val builder = NotificationCompat.Builder(context, channelId)
        .addExtras(Bundle())
        .setSmallIcon(smallIcon)
        .setContentTitle(title)
        .setContentText(body)
        .setSubText(subText)
        .setColor(parsedColor)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setShowWhen(true)
        .setWhen(endAtLong)
        .setUsesChronometer(true)
        .setChronometerCountDown(true)
        // Evita que o relógio nativo fique contando negativo (-00:01) se o app não atualizar a tempo.
        .setTimeoutAfter(remainingMs + 1500L)
        .setCategory(NotificationCompat.CATEGORY_ALARM)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setPriority(NotificationCompat.PRIORITY_LOW)

      if (pendingIntent != null) {
        builder.setContentIntent(pendingIntent)
      }

      try {
        manager.notify(notificationId, builder.build())
        true
      } catch (_: SecurityException) {
        false
      } catch (_: Exception) {
        false
      }
    }

    AsyncFunction("dismiss") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val manager =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
          ?: return@AsyncFunction false
      try {
        manager.cancel(notificationId)
        true
      } catch (_: Exception) {
        false
      }
    }
  }

  private fun ensureChannel(manager: NotificationManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val existing = manager.getNotificationChannel(channelId)
      if (existing != null) return

      val channel = NotificationChannel(
        channelId,
        "Contagem ao vivo (barra)",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Mostra o cronômetro em contagem regressiva na barra de notificações."
        setSound(null, null)
        enableVibration(false)
        setShowBadge(false)
        lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
      }
      manager.createNotificationChannel(channel)
    }
  }

  private fun resolveSmallIcon(context: Context): Int {
    val pkg = context.packageName
    val notifIcon = context.resources.getIdentifier("notification_icon", "drawable", pkg)
    if (notifIcon != 0) return notifIcon

    val launcherIcon = context.resources.getIdentifier("ic_launcher", "mipmap", pkg)
    if (launcherIcon != 0) return launcherIcon

    return android.R.drawable.ic_lock_idle_alarm
  }

  private fun parseSafeColor(colorHex: String): Int {
    return try {
      Color.parseColor(colorHex)
    } catch (_: Exception) {
      Color.parseColor("#22C55E")
    }
  }
}
