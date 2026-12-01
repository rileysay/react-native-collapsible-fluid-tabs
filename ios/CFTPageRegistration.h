#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

// One registered page and the list's scroll view inside it.
@interface CFTPageRegistration : NSObject
@property (nonatomic, weak, nullable) UIView *page;
@property (nonatomic, weak, nullable) UIScrollView *scrollView;
@property (nonatomic) NSInteger index;
@end

NS_ASSUME_NONNULL_END
