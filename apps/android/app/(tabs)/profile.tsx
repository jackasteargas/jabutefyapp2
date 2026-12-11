import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { mobileFetch, setStoredToken } from '../../src/api';

export default function ProfileTab() {
  const router = useRouter();
  const meQuery = useQuery({
    queryKey: ['mobile-me'],
    queryFn: () =>
      mobileFetch<{ user: { fullName: string; username: string; bio: string } }>('/api/auth/me'),
  });

  const handleLogout = async () => {
    await setStoredToken(null);
    router.replace('/');
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.name}>{meQuery.data?.user.fullName || 'Member'}</Text>
        <Text style={styles.handle}>@{meQuery.data?.user.username}</Text>
        {meQuery.data?.user.bio ? <Text style={styles.bio}>{meQuery.data.user.bio}</Text> : null}
        <Pressable onPress={handleLogout} style={styles.logout}>
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F2F5', padding: 16 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 20, gap: 8 },
  name: { fontSize: 20, fontWeight: '800' },
  handle: { color: '#65676B', fontSize: 14 },
  bio: { fontSize: 14, marginTop: 6 },
  logout: {
    marginTop: 14,
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  logoutText: { color: '#DC2626', fontWeight: '700' },
});
