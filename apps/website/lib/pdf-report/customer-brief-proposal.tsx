import { Text, View } from '@react-pdf/renderer'

import type { CustomerBriefCopy } from './customer-brief-copy'
import { linesOf, ROW_TINT, SECTION_H, sectionTitle, text, TEXT_PT } from './customer-brief-style'
import { PDF_COLORS } from './theme'

/** „Unser Vorschlag": nummerierte Punkte, in der Kurzfassung und über die ganze Breite im Bericht. */
type Proposal = CustomerBriefCopy['proposal']

const NUMBER_W = 26
const NUMBER_CIRCLE = 18
const ITEM_GAP = 8

const itemH = (item: Proposal['items'][number], width: number) =>
  Math.max(
    NUMBER_CIRCLE,
    linesOf(`${item.lead} ${item.text}`, TEXT_PT, width - NUMBER_W) * TEXT_PT * 1.4,
  )

export const proposalListH = ({ items }: Proposal, width: number): number =>
  SECTION_H +
  8 +
  items.reduce((sum, item) => sum + itemH(item, width), 0) +
  (items.length - 1) * ITEM_GAP

export function ProposalList({ proposal, width }: { proposal: Proposal; width: number }) {
  return (
    <View>
      <Text style={{ ...sectionTitle, marginBottom: 8 }}>{proposal.title}</Text>
      {proposal.items.map((item, i) => (
        <View
          key={item.lead}
          style={{
            flexDirection: 'row',
            marginBottom: i < proposal.items.length - 1 ? ITEM_GAP : 0,
          }}
        >
          <View
            style={{
              width: NUMBER_CIRCLE,
              height: NUMBER_CIRCLE,
              borderRadius: NUMBER_CIRCLE / 2,
              backgroundColor: ROW_TINT,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: NUMBER_W - NUMBER_CIRCLE,
            }}
          >
            <Text
              style={{ fontSize: 10, lineHeight: 1, fontWeight: 700, color: PDF_COLORS.accent }}
            >
              {String(i + 1)}
            </Text>
          </View>
          <Text style={{ ...text(TEXT_PT), width: width - NUMBER_W }}>
            <Text style={{ fontWeight: 700, color: PDF_COLORS.ink }}>{item.lead}</Text> {item.text}
          </Text>
        </View>
      ))}
    </View>
  )
}
