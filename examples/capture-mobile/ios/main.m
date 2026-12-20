#import <UIKit/UIKit.h>

static UIColor *Background(NSInteger degrees) {
    if (degrees < 10) return [UIColor colorWithRed:0.79 green:0.89 blue:1.00 alpha:1];
    if (degrees < 22) return [UIColor colorWithRed:0.77 green:0.94 blue:0.87 alpha:1];
    return [UIColor colorWithRed:1.00 green:0.84 blue:0.72 alpha:1];
}

static UILabel *Label(NSString *text, CGFloat size, UIFontWeight weight) {
    UILabel *label = [[UILabel alloc] init];
    label.text = text;
    label.textAlignment = NSTextAlignmentCenter;
    label.textColor = [UIColor colorWithRed:0.06 green:0.15 blue:0.23 alpha:1];
    label.font = [UIFont systemFontOfSize:size weight:weight];
    label.adjustsFontSizeToFitWidth = YES;
    label.minimumScaleFactor = 0.4;
    return label;
}

@interface WeatherSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property(nonatomic, strong) UIWindow *window;
@end

@implementation WeatherSceneDelegate
- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
    options:(UISceneConnectionOptions *)options {
    NSArray<NSString *> *args = NSProcessInfo.processInfo.arguments;
    NSString *city = args.count > 1 ? args[1] : @"Paris";
    NSInteger degrees = args.count > 2 ? args[2].integerValue : 18;
    NSString *reading = [NSString stringWithFormat:@"%ld°C", (long)degrees];

    UIViewController *screen = [[UIViewController alloc] init];
    screen.view.backgroundColor = Background(degrees);
    UILabel *caption = Label(@"Refract · test fixture", 17, UIFontWeightMedium);
    UIStackView *stack = [[UIStackView alloc] initWithArrangedSubviews:@[
        caption, Label(city, 44, UIFontWeightSemibold), Label(reading, 108, UIFontWeightBold)
    ]];
    stack.axis = UILayoutConstraintAxisVertical;
    stack.spacing = 6;
    [stack setCustomSpacing:28 afterView:caption];
    stack.translatesAutoresizingMaskIntoConstraints = NO;
    [screen.view addSubview:stack];
    UILayoutGuide *safe = screen.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [stack.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor constant:24],
        [stack.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor constant:-24],
        [stack.centerYAnchor constraintEqualToAnchor:safe.centerYAnchor]
    ]];

    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = screen;
    [self.window makeKeyAndVisible];
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end

@implementation AppDelegate
@end

int main(int argc, char **argv) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass(AppDelegate.class));
    }
}
