package dev.motu.android

import android.graphics.RenderNode
import android.view.View
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowViewRootImpl

/**
 * A window whose frames the live view draws has THAT renderer as its renderer: a render-thread
 * animation a view starts (a ripple's `RenderNodeAnimator`s, `ViewPropertyAnimator.withLayer`…)
 * registers its node with the window's renderer, exactly as `ViewRootImpl` does on a device with
 * its `ThreadedRenderer`. Without it the sandbox's window has no hardware renderer: the node waits
 * in `AttachInfo.mPendingAnimatingRenderNodes`, the live renderer syncs the node's new animators
 * with no animation handle (hwui logs "Trying to start new animators … without an animation handle!"
 * every frame), and they never run. A window nobody draws live keeps the sandbox's own behaviour.
 */
@Implements(className = "android.view.ViewRootImpl", isInAndroidSdk = false)
class WindowRenderer : ShadowViewRootImpl() {
    @Implementation
    protected fun registerAnimatingRenderNode(node: RenderNode) {
        val window = realField.get(this) // the ViewRootImpl (hidden from the SDK this compiles against)
        val live = LiveSurface.drawing(getView.invoke(window) as View?)
        if (live != null) live.registerAnimating(node) else original.invoke(window, node)
    }

    private companion object {
        val viewRootImpl: Class<*> = Class.forName("android.view.ViewRootImpl")
        val realField = ShadowViewRootImpl::class.java.getDeclaredField("realObject").apply { isAccessible = true }
        val getView = viewRootImpl.getMethod("getView")
        val original by lazy {
            viewRootImpl.getDeclaredMethod("\$\$robo\$\$android_view_ViewRootImpl\$registerAnimatingRenderNode", RenderNode::class.java)
                .apply { isAccessible = true }
        }
    }
}
