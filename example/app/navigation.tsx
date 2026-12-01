import { useRouter } from 'expo-router';
import { NavigationScreen } from '../src/NavigationScreens';

export default function NavigationDemo() {
  const router = useRouter();
  return <NavigationScreen onBack={() => router.back()} />;
}
