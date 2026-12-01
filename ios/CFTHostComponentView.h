#import <React/RCTViewComponentView.h>

@class CFTScrollCoordinator;

NS_ASSUME_NONNULL_BEGIN

// The CollapsibleFluidTabsHost component. It wraps the header chrome and the
// pager, and the active list's pan is moved onto it.
@interface CFTHostComponentView : RCTViewComponentView
@property (nonatomic, strong, readonly) CFTScrollCoordinator *coordinator;
@end

NS_ASSUME_NONNULL_END
