import { useRouter } from 'expo-router';
import { NavigationScreen } from '../src/NavigationScreens';

export default function NestedDemo() {
  const router = useRouter();
  return <NavigationScreen nested onBack={() => router.back()} />;
}
