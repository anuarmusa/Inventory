import { Ionicons } from '@expo/vector-icons';
import { type Href, Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSession } from '../session/SessionProvider';
import { Card, IconCircle } from '../ui/kit';
import { colors, ui } from '../ui/styles';

/**
 * "Connect to another server", from Settings or from a pairing link for a different server. The phone
 * forgets the server it's on (its data, photos and Unsent Actions) and then pairs afresh: straight
 * on to naming the phone when a link brought the new server's code, otherwise to "Connect at home".
 */
export default function SwitchServer() {
  const { session, unsent, sync, syncState, forgetServer } = useSession();
  const { server: next, code } = useLocalSearchParams<{ server?: string; code?: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) {
    return (
      <View style={ui.centered}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  // Not on a server (or just forgot it): carry on to pairing.
  if (!session.server) {
    const target: Href = next && code ? { pathname: '/connect/name', params: { server: next, code } } : '/connect';
    return <Redirect href={target} />;
  }

  const current = session.server;
  const pending = unsent.length;

  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await forgetServer();
    } catch {
      setError('This phone couldn’t forget the server. Close the app, open it again and try once more.');
      setBusy(false);
    }
  };

  const confirm = () => {
    if (pending === 0) return void go();
    Alert.alert(
      pending === 1 ? 'Lose 1 unsent change?' : `Lose ${pending} unsent changes?`,
      `They haven’t reached ${current} and will be gone from this phone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Lose them and connect', style: 'destructive', onPress: () => void go() },
      ],
    );
  };

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={[ui.screen, { paddingBottom: 32 }]}>
      <Stack.Screen options={{ headerShown: true, title: 'Another server' }} />

      <Card style={{ gap: 14 }}>
        <ServerRow icon="server-outline" color={colors.mute} background="rgba(95,115,144,0.12)" label="Now connected to" value={current} detail={session.deviceName ?? undefined} />
        <View style={styles.arrow}>
          <Ionicons name="arrow-down" size={18} color={colors.accent} />
        </View>
        <ServerRow icon="server" color={colors.accent} background={colors.accentSoft} label="Connect to" value={next ?? 'The server you choose next'} />
      </Card>

      <Text style={ui.body}>
        This phone forgets the Supplies, Assets, Activity and photos it has from {current}, then connects to the new server and takes
        everything from there.
      </Text>
      <Text style={ui.mute}>Nothing is deleted on {current}. To go back to it later, connect to it again the same way.</Text>

      {pending > 0 && (
        <View style={[ui.note, { gap: 10 }]}>
          <Text style={ui.noteText}>
            {pending === 1 ? '1 change hasn’t' : `${pending} changes haven’t`} reached {current} yet. Sync first, or they’re lost.
          </Text>
          <Pressable style={[ui.secondary, styles.inline]} onPress={() => void sync()} disabled={syncState.syncing || busy}>
            <Ionicons name="sync" size={18} color={colors.ink} />
            <Text style={ui.secondaryText}>{syncState.syncing ? 'Syncing…' : 'Sync now'}</Text>
          </Pressable>
        </View>
      )}

      {error && (
        <View style={ui.error}>
          <Text style={ui.errorText}>{error}</Text>
        </View>
      )}

      <Pressable style={[ui.primary, styles.inline]} onPress={confirm} disabled={busy || syncState.syncing}>
        <Ionicons name="swap-horizontal" size={20} color="#fff" />
        <Text style={ui.primaryText}>{busy ? 'Disconnecting…' : 'Disconnect and connect'}</Text>
      </Pressable>
      <Pressable style={ui.secondary} onPress={() => router.back()} disabled={busy}>
        <Text style={ui.secondaryText}>Stay on {current}</Text>
      </Pressable>
    </ScrollView>
  );
}

function ServerRow({
  icon,
  color,
  background,
  label,
  value,
  detail,
}: {
  icon: 'server' | 'server-outline';
  color: string;
  background: string;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <View style={styles.row}>
      <IconCircle name={icon} color={color} background={background} size={42} />
      <View style={{ flex: 1 }}>
        <Text style={ui.label}>{label}</Text>
        <Text style={styles.value} numberOfLines={1}>
          {value}
        </Text>
        {detail ? <Text style={ui.mute}>{detail}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  value: { fontSize: 17, fontWeight: '700', color: colors.ink },
  arrow: { marginLeft: 12, width: 18 },
  inline: { flexDirection: 'row', justifyContent: 'center', gap: 10 },
});
