import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { ArrowLeft, MailCheck } from 'lucide-react-native';
import { Screen } from '@/components/ui/Screen';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { GlassCard } from '@/components/ui/GlassCard';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useTheme } from '@/hooks/useTheme';
import { haptics } from '@/lib/utils';

export default function SignupScreen() {
  const colors = useTheme();
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);

  const handleSignup = async () => {
    setError(null);
    if (!isSupabaseConfigured) {
      setError('Configure EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env.');
      return;
    }
    if (!fullName.trim() || !email.trim() || password.length < 8) {
      setError('Enter your name, valid email, and a password of at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { data: { full_name: fullName.trim() } },
      });
      if (signUpErr) throw signUpErr;
      haptics.success();
      if (data.session) {
        router.replace('/(auth)/profile-setup');
      } else {
        setVerificationSent(true);
      }
    } catch (err) {
      haptics.error();
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom']} keyboardAvoiding>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} style={styles.back} hitSlop={10}>
          <ArrowLeft size={22} color={colors.text} />
        </Pressable>

        {verificationSent ? (
          <GlassCard style={{ gap: 12, marginTop: 24, alignItems: 'center', paddingVertical: 28 }}>
            <MailCheck size={36} color={colors.accent} />
            <Text style={[styles.title, { color: colors.text, textAlign: 'center' }]}>
              Check your inbox
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary, textAlign: 'center' }]}>
              We sent a verification link to {email.trim().toLowerCase()}. Verify your email, then sign in.
            </Text>
            <Button
              title="Back to sign in"
              onPress={() => router.replace('/(auth)/login')}
              style={{ width: '100%', marginTop: 8 }}
            />
          </GlassCard>
        ) : (
          <>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.text }]}>Create account</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                Your personal space for calm, focused productivity.
              </Text>
            </View>

            <View style={styles.form}>
              <Input
                label="Full name"
                value={fullName}
                onChangeText={setFullName}
                placeholder="Alex Rivera"
                autoComplete="name"
              />
              <Input
                label="Email"
                value={email}
                onChangeText={setEmail}
                placeholder="you@domain.com"
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
              />
              <Input
                label="Password"
                value={password}
                onChangeText={setPassword}
                placeholder="Minimum 8 characters"
                secureTextEntry
                autoComplete="password-new"
              />
              {error ? <Text style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
              <Button title="Create account" onPress={handleSignup} loading={loading} />
            </View>

            <View style={styles.footer}>
              <Text style={{ color: colors.textSecondary, fontSize: 14 }}>Already have an account? </Text>
              <Link href="/(auth)/login" asChild>
                <Pressable>
                  <Text style={{ color: colors.accent, fontSize: 14, fontWeight: '600' }}>
                    Sign in
                  </Text>
                </Pressable>
              </Link>
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 16, paddingBottom: 28, gap: 24 },
  back: { width: 38, height: 38, justifyContent: 'center' },
  header: { gap: 8 },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.6 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  form: { gap: 14 },
  error: { fontSize: 13 },
  footer: { flexDirection: 'row', justifyContent: 'center', marginTop: 'auto' },
});
