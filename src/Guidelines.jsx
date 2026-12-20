import React from 'react'
import { CalendarCheck, HandHeart, House, Sprout, UserRoundCheck, Users } from 'lucide-react'
import { keyGuideline } from './data/guidelines.js'

// One icon per guideline, in the order every language lists them (see data/guidelines.js).
const icons = [Users, CalendarCheck, House, Sprout, UserRoundCheck, HandHeart]

// The guidelines as a list: the start screen and the Guidelines panel both show it.
// The point that Samithi includes Bhajan Mandali is highlighted, and the last one, the
// spirit in which to answer, stands apart from the definitions.
export function GuidelineList({ guide, lang }) {
  return (
    <div className="sdf-guideline-list" lang={lang}>
      {guide.items.map(([term, text], i) => {
        const Icon = icons[i] || Sprout
        return (
          <div key={i} className={'sdf-guideline' + (i === keyGuideline ? ' sdf-guideline-key'
            : i === guide.items.length - 1 ? ' sdf-guideline-spirit' : '')}>
            <span className="sdf-guideline-icon"><Icon size={18} aria-hidden="true" /></span>
            <p>
              {term && <span className="sdf-guideline-term">{term}</span>}
              {text}
            </p>
          </div>
        )
      })}
    </div>
  )
}
