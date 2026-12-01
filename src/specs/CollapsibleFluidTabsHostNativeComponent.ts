import { codegenNativeComponent } from 'react-native';
import type { CodegenTypes, HostComponent, ViewProps } from 'react-native';

export interface NativeProps extends ViewProps {
  activePageIndex?: CodegenTypes.WithDefault<CodegenTypes.Int32, 0>;
  paging?: CodegenTypes.WithDefault<boolean, false>;
}

export default codegenNativeComponent<NativeProps>(
  'CollapsibleFluidTabsHost'
) as HostComponent<NativeProps>;
