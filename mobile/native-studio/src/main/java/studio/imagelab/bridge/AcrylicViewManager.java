package studio.imagelab.bridge;

import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.annotations.ReactProp;

public final class AcrylicViewManager extends SimpleViewManager<AcrylicView> {
    @Override public String getName() { return "StudioAcrylicView"; }

    @Override protected AcrylicView createViewInstance(ThemedReactContext context) {
        return new AcrylicView(context);
    }

    @ReactProp(name = "variant") public void setVariant(AcrylicView view, String value) {
        view.setVariant(value);
    }

    @ReactProp(name = "tone") public void setTone(AcrylicView view, String value) {
        view.setTone(value);
    }

    @ReactProp(name = "dark", defaultBoolean = false) public void setDark(AcrylicView view, boolean value) {
        view.setDark(value);
    }

    @ReactProp(name = "shadowDepth", defaultFloat = 1f) public void setShadowDepth(AcrylicView view, float value) {
        view.setShadowDepth(value);
    }

    @ReactProp(name = "lifted", defaultBoolean = false) public void setLifted(AcrylicView view, boolean value) {
        view.setLifted(value);
    }

    @ReactProp(name = "layer") public void setLayer(AcrylicView view, String value) {
        view.setLayer(value);
    }

    @ReactProp(name = "radius", defaultFloat = 0) public void setRadius(AcrylicView view, float value) {
        view.setRadius(value);
    }
}
