import { Link, Redirect, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';
import { pairingLink, parsePairingLink } from '@inventory/shared';
import { sameServer } from '../session/session';
import { useSession } from '../session/SessionProvider';
import { ui } from '../ui/styles';

/**
 * Opened by the "Connect this phone" link: inventory://pair?server=…&code=… A link for a different
 * server than this phone's goes to "Connect to another server" first.
 */
export default function Pair() {
  const { session } = useSession();
  const params = useLocalSearchParams<{ server?: string; code?: string }>();
  const target = parsePairingLink(pairingLink({ server: params.server ?? '', code: params.code ?? '' }));

  // A link for another server than this phone's: offer to switch (it forgets the current one).
  if (target && session?.server && !sameServer(session.server, target.server)) {
    return <Redirect href={{ pathname: '/switch-server', params: { server: target.server, code: target.code } }} />;
  }
  if (session?.status === 'ready') return <Redirect href="/" />;
  if (target) return <Redirect href={{ pathname: '/connect/name', params: { server: target.server, code: target.code } }} />;

  return (
    <View style={ui.centered}>
      <Text style={ui.body}>That link isn’t a working pairing link. Get a new one from the download page.</Text>
      <Link href="/connect" style={[ui.secondary, ui.secondaryText, { alignSelf: 'stretch', textAlign: 'center' }]}>
        Connect another way
      </Link>
    </View>
  );
}
