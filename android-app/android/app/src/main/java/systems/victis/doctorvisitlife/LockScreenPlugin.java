package systems.victis.doctorvisitlife;

import android.app.WallpaperManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Sets the ICE card picture as the lock-screen wallpaper, only when the person taps "Set as my lock screen" and
 * says yes. The home screen is left alone. Uses SET_WALLPAPER, a normal permission granted at install.
 */
@CapacitorPlugin(name = "VictisLockScreen")
public class LockScreenPlugin extends Plugin {

    private static final int MAX_BYTES = 20 * 1024 * 1024;

    @PluginMethod
    public void set(PluginCall call) {
        String png = call.getString("png");
        if (png == null || png.isEmpty() || png.length() > MAX_BYTES) {
            call.reject("No picture to set.");
            return;
        }
        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(png, Base64.DEFAULT);
                Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bmp == null) {
                    call.reject("That picture couldn't be read.");
                    return;
                }
                WallpaperManager wm = WallpaperManager.getInstance(getContext());
                // FLAG_LOCK (Android 7+, the app's minimum) changes only the lock screen.
                wm.setBitmap(bmp, null, true, WallpaperManager.FLAG_LOCK);
                bmp.recycle();
                call.resolve();
            } catch (Exception e) {
                call.reject("Your phone didn't allow it. Save the picture and set it in your phone's settings.");
            }
        }).start();
    }
}
