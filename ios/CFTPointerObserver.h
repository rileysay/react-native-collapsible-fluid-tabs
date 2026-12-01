#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// A passive observer: it never wins or prevents a gesture, and counts every
// finger on the host, including before UIKit or the pager recognizes a drag.
@interface CFTPointerObserver : UIGestureRecognizer
@property (nonatomic, copy, nullable) void (^pointerCountChanged)(NSUInteger pointerCount);
@property (nonatomic, readonly) NSUInteger pointerCount;
// Drops every finger, down or not: for when the host leaves the screen or the
// app is put away, and no end of those touches will be heard.
- (void)forgetAllTouches;
@end

NS_ASSUME_NONNULL_END
