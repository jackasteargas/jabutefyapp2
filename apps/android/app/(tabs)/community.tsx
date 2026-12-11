import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { mobileFetch } from '../../src/api';

export default function CommunityTab() {
  const groupsQuery = useQuery({
    queryKey: ['mobile-groups'],
    queryFn: () => mobileFetch<{ groups: Array<{ id: number; name: string }> }>('/api/groups'),
  });
  const marketQuery = useQuery({
    queryKey: ['mobile-market'],
    queryFn: () =>
      mobileFetch<{ listings: Array<{ id: number; title: string; priceCents: number }> }>(
        '/api/marketplace'
      ),
  });

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.heading}>Groups</Text>
      {(groupsQuery.data?.groups || []).map((g) => (
        <View key={g.id} style={styles.card}>
          <Text style={styles.title}>{g.name}</Text>
        </View>
      ))}
      <Text style={styles.heading}>Marketplace</Text>
      {(marketQuery.data?.listings || []).map((m) => (
        <View key={m.id} style={styles.card}>
          <Text style={styles.title}>{m.title}</Text>
          <Text style={styles.sub}>${(m.priceCents / 100).toFixed(2)}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F2F5', padding: 12 },
  heading: { fontSize: 17, fontWeight: '700', marginVertical: 8 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 14, marginBottom: 8 },
  title: { fontWeight: '600', fontSize: 15 },
  sub: { color: '#1877F2', fontWeight: '700', marginTop: 4 },
});
