#import "CFTPageComponentView.h"

#import "CFTHostComponentView.h"
#import "CFTScrollCoordinator.h"

#import <react/renderer/components/CollapsibleFluidTabsSpec/ComponentDescriptors.h>
#import <react/renderer/components/CollapsibleFluidTabsSpec/Props.h>

using namespace facebook::react;

@implementation CFTPageComponentView {
  NSInteger _pageIndex;
  __weak CFTHostComponentView *_registeredHost;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<CollapsibleFluidTabsPageComponentDescriptor>();
}

// Its registration belongs to one container's host, so it is never reused for
// another.
+ (BOOL)shouldBeRecycled
{
  return NO;
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps = std::make_shared<const CollapsibleFluidTabsPageProps>();
    _props = defaultProps;
  }
  return self;
}

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps
{
  const auto &newProps = *std::static_pointer_cast<const CollapsibleFluidTabsPageProps>(props);
  _pageIndex = MAX(0, (NSInteger)newProps.pageIndex);
  [super updateProps:props oldProps:oldProps];
}

- (void)finalizeUpdates:(RNComponentViewUpdateMask)updateMask
{
  [super finalizeUpdates:updateMask];
  if (updateMask & RNComponentViewUpdateMaskProps) [self updateRegistration];
}

// Registers with the nearest host above, once on screen, and leaves a host it
// is no longer under.
- (void)updateRegistration
{
  CFTHostComponentView *nextHost = nil;
  for (UIView *view = self.superview; view; view = view.superview) {
    if ([view isKindOfClass:CFTHostComponentView.class]) {
      nextHost = (CFTHostComponentView *)view;
      break;
    }
  }
  CFTHostComponentView *registeredHost = _registeredHost;
  if (registeredHost != nextHost) {
    [registeredHost.coordinator unregisterPage:self];
    _registeredHost = nextHost;
  }
  if (!nextHost || !self.window) return;
  [nextHost.coordinator registerPage:self index:_pageIndex];
}

- (void)didMoveToSuperview
{
  [super didMoveToSuperview];
  [self updateRegistration];
}

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  if (self.window) {
    [self updateRegistration];
    return;
  }
  [_registeredHost.coordinator unregisterPage:self];
  _registeredHost = nil;
}

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index
{
  [super mountChildComponentView:childComponentView index:index];
  [self updateRegistration];
}

- (void)unmountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index
{
  // Before the list goes, so its pan is back on it before Fabric can reuse it.
  [_registeredHost.coordinator unregisterPage:self];
  [super unmountChildComponentView:childComponentView index:index];
  [self updateRegistration];
}

- (void)layoutSubviews
{
  [super layoutSubviews];
  [self updateRegistration];
}

@end
