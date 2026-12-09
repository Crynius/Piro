package com.pirover.app;

import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Collections;

@CapacitorPlugin(name = "NetInfo")
public class NetInfoPlugin extends Plugin {

    /** Lista las IPv4 del celular, incluida la del punto de acceso (hotspot). */
    @PluginMethod
    public void getAddresses(PluginCall call) {
        JSArray list = new JSArray();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress addr : Collections.list(ni.getInetAddresses())) {
                    if (addr instanceof Inet4Address) {
                        JSObject item = new JSObject();
                        item.put("iface", ni.getName());
                        item.put("address", addr.getHostAddress());
                        list.put(item);
                    }
                }
            }
        } catch (Exception e) {
            call.reject("No se pudieron leer las redes: " + e.getMessage());
            return;
        }
        JSObject ret = new JSObject();
        ret.put("addresses", list);
        call.resolve(ret);
    }

    /** Guarda una imagen JPEG (en base64) en la galería, carpeta Pictures/Piro. */
    @PluginMethod
    public void saveImage(PluginCall call) {
        String data = call.getString("base64");
        String name = call.getString("name", "pirover_" + System.currentTimeMillis() + ".jpg");
        if (data == null) {
            call.reject("Falta la imagen");
            return;
        }
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            Context ctx = getContext();
            String where;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Piro");
                Uri uri = ctx.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new Exception("la galería no respondió");
                OutputStream out = ctx.getContentResolver().openOutputStream(uri);
                if (out == null) throw new Exception("no se pudo abrir el archivo");
                try {
                    out.write(bytes);
                } finally {
                    out.close();
                }
                where = "Galería > Pictures/Piro";
            } else {
                File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "Piro");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("no se pudo crear la carpeta");
                File file = new File(dir, name);
                FileOutputStream out = new FileOutputStream(file);
                try {
                    out.write(bytes);
                } finally {
                    out.close();
                }
                where = file.getAbsolutePath();
            }
            JSObject ret = new JSObject();
            ret.put("path", where);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No se pudo guardar: " + e.getMessage());
        }
    }
}
