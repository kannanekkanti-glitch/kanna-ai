import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, CheckCircle2 } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { GlassCard } from '@/components/ui/GlassCard';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/hooks/useTheme';

export default function ForgotPasswordScreen() {
  const colors = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleReset = async () => {
    setError(null);
    if (!email.trim()) {
      setError('Enter your account email.');
      return;
    }
    setLoading(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase()
      );
      if (resetErr) throw resetErr;
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset link.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']} keyboardAvoiding>
      <View style={styles.container}>
        <Pressable onPress={() => router.back()} style={styles.back} hitSlop={10}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>

        {sent ? (
          <GlassCard style={{ gap: 12, alignItems: 'center', paddingVertical: 28 }}>
            <CheckCircle2 size={36} color={colors.success} />
            <Text style={[styles.title, { color: colors.text }]}>Reset link sent</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary, textAlign: 'center' }]}>
              Follow the email instructions sent to {email.trim().toLowerCase()}.
            </Text>
            <Button
              title="Back to sign in"
              onPress={() => router.replace('/(auth)/login')}
              style={{ width: '100%', marginTop: 8 }}
            />
          </GlassCard>
        ) : (
          <View style={{ gap: 20 }}>
            <View style={{ gap: 8 }}>
              <Text style={[styles.title, { color: colors.text }]}>Reset password</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                Enter your email and we will send a secure reset link.
              </Text>
            </View>
            <Input
              label="Email"
              value={email}
              onChangeText={setEmail}
              placeholder="you@domain.com"
              autoCapitalize="none"
              keyboardType="email-address"
            />
            {error ? <Text style={{ color: colors.danger, fontSize: 13 }}>{error}</Text> : null}
            <Button title="Send reset link" onPress={handleReset} loading={loading} />
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 24, paddingTop: 16, gap: 24 },
  back: { width: 38, height: 38, justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 22 },
});
