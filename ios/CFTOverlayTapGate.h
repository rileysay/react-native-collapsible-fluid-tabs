#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// Holds the hosted list's pan and the host's Native gesture back for a touch
// that starts on a control laid over a page, outside its list, such as a
// floating button. On a plain screen such a control is a sibling of the list,
// so the list's pan never sees the touch. Here the pan sits on the host, above
// the control, and a list still gliding would take a still tap as catching
// its glide, cancelling the press.
//
// This recognizes when the only finger on the host lifts less than 10 points
// from where it came down, which fails the pan and the Native gesture, so the
// tap reaches the control. It fails as soon as the finger moves 10 points, or
// another finger comes down on the host, so a drag from the control scrolls
// the list or pages the pager as before. It cancels no touches and delays no
// touch delivery.
@interface CFTOverlayTapGate : UIGestureRecognizer
@property (nonatomic, weak, nullable) UIGestureRecognizer *blockedPan;
@property (nonatomic, weak, nullable) UIGestureRecognizer *blockedHandler;
@end

NS_ASSUME_NONNULL_END
