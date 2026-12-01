#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// Holds back only the hosted list's pan and the host's Native gesture, and
// only while the coordinator lets this pan see a header touch as the pager
// settles, so a vertical drag then does not scroll a list that is changing.
@interface CFTHeaderPagingGate : UIPanGestureRecognizer
@property (nonatomic, weak, nullable) UIGestureRecognizer *blockedPan;
@property (nonatomic, weak, nullable) UIGestureRecognizer *blockedHandler;
@end

NS_ASSUME_NONNULL_END
