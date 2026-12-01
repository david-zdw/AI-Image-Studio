package studio.imagelab.mobile;

import android.app.Application;
import com.facebook.hermes.reactexecutor.HermesExecutorFactory;
import com.facebook.react.ReactApplication;
import com.facebook.react.ReactHost;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.JavaScriptExecutorFactory;
import com.facebook.react.shell.MainReactPackage;
import com.facebook.react.soloader.OpenSourceMergedSoMapping;
import com.facebook.soloader.SoLoader;
import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import studio.imagelab.bridge.StudioPackage;

public final class StudioApplication extends Application implements ReactApplication {
    private final ReactNativeHost host = new ReactNativeHost(this) {
        @Override public boolean getUseDeveloperSupport() { return false; }
        @Override protected String getJSMainModuleName() { return "index"; }
        @Override protected String getBundleAssetName() { return "index.android.bundle"; }
        @Override protected JavaScriptExecutorFactory getJavaScriptExecutorFactory() { return new HermesExecutorFactory(); }
        @Override protected List<ReactPackage> getPackages() { return Arrays.asList(new MainReactPackage(), new StudioPackage()); }
    };
    @Override public ReactNativeHost getReactNativeHost() { return host; }
    @Override public ReactHost getReactHost() { return null; }
    @Override public void onCreate() {
        super.onCreate();
        // Android's static manifest cannot enumerate a runtime-selected gateway. RN
        // networking (including Fresco and WebSocket) must not inherit that opt-in.
        com.facebook.react.modules.network.OkHttpClientProvider.setOkHttpClientFactory(() ->
            com.facebook.react.modules.network.OkHttpClientProvider.createClientBuilder()
                .connectionSpecs(java.util.Arrays.asList(okhttp3.ConnectionSpec.MODERN_TLS, okhttp3.ConnectionSpec.COMPATIBLE_TLS))
                .followSslRedirects(false)
                .addInterceptor(chain -> {
                    if (!chain.request().url().isHttps()) throw new IOException("HTTPS required");
                    return chain.proceed(chain.request());
                }).build());
        try { SoLoader.init(this, OpenSourceMergedSoMapping.INSTANCE); }
        catch (IOException e) { throw new IllegalStateException("无法加载本机图像运行库", e); }
    }
}
