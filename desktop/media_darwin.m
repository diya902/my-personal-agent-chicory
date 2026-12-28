//go:build darwin

#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

// Wails' delegate for the app's web view (WailsContext) never answers when a page
// asks for the microphone, so getUserMedia waits forever. Before any window is
// made, give that class the answer: the app's own page may use the microphone
// (for voice notes); nothing else may, and no page may use the camera. macOS
// still asks the person once, as usual.
@interface ChicoryMediaHook : NSObject
@end

@implementation ChicoryMediaHook

+ (void)load {
    if (@available(macOS 12.0, *)) {
        Class cls = NSClassFromString(@"WailsContext");
        SEL sel = @selector(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:);
        if (!cls || class_getInstanceMethod(cls, sel)) return;
        IMP imp = imp_implementationWithBlock(^(id me, WKWebView *webView, WKSecurityOrigin *origin, WKFrameInfo *frame,
                                                WKMediaCaptureType type, void (^decisionHandler)(WKPermissionDecision)) {
            BOOL ownPage = frame.isMainFrame && [origin.protocol isEqualToString:@"wails"];
            decisionHandler(ownPage && type == WKMediaCaptureTypeMicrophone ? WKPermissionDecisionGrant : WKPermissionDecisionDeny);
        });
        class_addMethod(cls, sel, imp, "v@:@@@q@?");
    }
}

@end
