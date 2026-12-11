import React from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { mobileFetch } from '../../src/api';

export default function MessagesTab() {
  const query = useQuery({
    queryKey: ['mobile-conversations'],
    queryFn: () =>
      mobileFetch<{
        conversations: Array<{
          id: number;
          title: string;
          members: Array<{ fullName: string }>;
          lastMessage: { body: string } | null;
        }>;
      }>('/api/conversations'),
  });

  return (
    <View style={styles.container}>
      <FlatList
        data={query.data?.conversations || []}
        keyExtractor={(c) => String(c.id)}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.title}>
              {item.title || item.members.map((m) => m.fullName).join(', ')}
            </Text>
            <Text style={styles.preview}>
              {item.lastMessage?.body || 'No messages yet'}
            </Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F0F2F5', padding: 12 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 12, padding: 14, marginBottom: 8, gap: 4 },
  title: { fontWeight: '700', fontSize: 15 },
  preview: { fontSize: 13, color: '#65676B' },
});
