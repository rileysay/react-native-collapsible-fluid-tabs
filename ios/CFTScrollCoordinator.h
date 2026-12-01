#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// Moves the active list's pan onto the host and back. See the top of
// CFTScrollCoordinator.mm for how this works.
@interface CFTScrollCoordinator : NSObject
- (instancetype)initWithHost:(UIView *)host NS_DESIGNATED_INITIALIZER;
- (instancetype)init NS_UNAVAILABLE;
+ (instancetype)new NS_UNAVAILABLE;
- (void)updateActivePageIndex:(NSInteger)index paging:(BOOL)paging;
- (void)setAttached:(BOOL)attached;
- (void)registerPage:(UIView *)page index:(NSInteger)index;
- (void)unregisterPage:(UIView *)page;
- (void)reconcile;
// The host's own recognizers changed: Gesture Handler bound or unbound the
// Native gesture on it, which is the cue to host the pan or give it back.
- (void)hostRecognizersChanged;
// Gives the hosted pan back and takes this coordinator's recognizers off the
// host. The host calls it from its dealloc with itself, since weak references
// to it already read nil by then. Nothing is hosted again afterwards.
- (void)tearDownWithHost:(nullable UIView *)host;
@end

NS_ASSUME_NONNULL_END
