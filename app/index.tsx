import { Redirect } from 'expo-router';
import { AuthLoadingScreen } from '../src/components/AuthLoadingScreen';
import { useAuth } from '../src/context/AuthContext';

export default function Index() {
  const { user, session, loading, isPasswordRecovery } = useAuth();

  if (loading) {
    return <AuthLoadingScreen />;
  }

  if (isPasswordRecovery) {
    return <Redirect href="/(auth)/reset-password" />;
  }

  if (!session || !user) {
    return <Redirect href="/(auth)/login" />;
  }

  if (user.role === 'admin') {
    return <Redirect href="/(admin)" />;
  }

  if (user.role === 'kid') {
    return <Redirect href="/(kid)" />;
  }

  return <Redirect href="/(auth)/login" />;
}
