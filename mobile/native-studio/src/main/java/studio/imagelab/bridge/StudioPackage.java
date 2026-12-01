package studio.imagelab.bridge;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;
import java.util.Collections;
import java.util.List;

public final class StudioPackage implements ReactPackage {
    @Override public List<NativeModule> createNativeModules(ReactApplicationContext context) { return java.util.Arrays.<NativeModule>asList(new StudioModule(context),new ResourceModule(context),new WheelFeedbackModule(context),new ImeWindowModule(context)); }
    @Override public List<ViewManager> createViewManagers(ReactApplicationContext context) { return Collections.<ViewManager>singletonList(new AcrylicViewManager()); }
}
