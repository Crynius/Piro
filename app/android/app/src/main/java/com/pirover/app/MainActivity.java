package com.pirover.app;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Plugin propio: IP del celular (para buscar el carro) y guardar capturas en la galería
        registerPlugin(NetInfoPlugin.class);
        super.onCreate(savedInstanceState);
        // La pantalla no se apaga mientras manejas
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}
