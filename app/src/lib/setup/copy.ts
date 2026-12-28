// The words of the language step. They live here, one set per language, because this step has to speak
// the PC's language before anything else in the guide is translated.
import { pickLanguage } from '../langpick'

type K = 'title' | 'detected' | 'keepLead' | 'unsupported' | 'unsupLead' | 'keep' | 'other' | 'pick' | 'chosen' | 'chosenLead' | 'cont'

const C: Record<string, Record<K, string>> = {
  en: { title: 'Your language', detected: 'It looks like you speak {0}.', keepLead: 'Keep it, or choose another language. You can change this later in Settings.', unsupported: 'Obsydyn is not available in {0} yet.', unsupLead: 'English is selected. You can choose another language.', keep: 'Keep {0}', other: 'Choose another language', pick: 'Choose your language', chosen: 'Obsydyn will speak {0}.', chosenLead: 'You can change this later in Settings.', cont: 'Continue' },
  nl: { title: 'Je taal', detected: 'Het lijkt erop dat je {0} spreekt.', keepLead: 'Houd deze taal of kies een andere. Je kunt dit later wijzigen bij Instellingen.', unsupported: 'Obsydyn is nog niet beschikbaar in het {0}.', unsupLead: 'Engels is gekozen. Je kunt een andere taal kiezen.', keep: '{0} houden', other: 'Andere taal kiezen', pick: 'Kies je taal', chosen: 'Obsydyn spreekt {0}.', chosenLead: 'Je kunt dit later wijzigen bij Instellingen.', cont: 'Verder' },
  tr: { title: 'Diliniz', detected: 'Konuştuğunuz dil {0} gibi görünüyor.', keepLead: 'Bunu koruyun ya da başka bir dil seçin. Daha sonra Ayarlar’dan değiştirebilirsiniz.', unsupported: 'Obsydyn henüz {0} dilinde yok.', unsupLead: 'İngilizce seçili. Başka bir dil seçebilirsiniz.', keep: '{0} kalsın', other: 'Başka dil seç', pick: 'Dilinizi seçin', chosen: 'Obsydyn’in dili: {0}.', chosenLead: 'Daha sonra Ayarlar’dan değiştirebilirsiniz.', cont: 'Devam' },
  'pt-BR': { title: 'Seu idioma', detected: 'Parece que você fala {0}.', keepLead: 'Mantenha ou escolha outro idioma. Você pode mudar isso depois em Configurações.', unsupported: 'O Obsydyn ainda não está disponível em {0}.', unsupLead: 'O inglês está selecionado. Você pode escolher outro idioma.', keep: 'Manter {0}', other: 'Escolher outro idioma', pick: 'Escolha seu idioma', chosen: 'O Obsydyn vai falar {0}.', chosenLead: 'Você pode mudar isso depois em Configurações.', cont: 'Continuar' },
  de: { title: 'Deine Sprache', detected: 'Es sieht so aus, als sprichst du {0}.', keepLead: 'Behalte sie oder wähle eine andere Sprache. Du kannst das später in den Einstellungen ändern.', unsupported: 'Obsydyn gibt es noch nicht auf {0}.', unsupLead: 'Englisch ist ausgewählt. Du kannst eine andere Sprache wählen.', keep: '{0} behalten', other: 'Andere Sprache wählen', pick: 'Sprache wählen', chosen: 'Obsydyn spricht {0}.', chosenLead: 'Du kannst das später in den Einstellungen ändern.', cont: 'Weiter' },
  fr: { title: 'Votre langue', detected: 'Il semble que vous parliez {0}.', keepLead: 'Gardez-la ou choisissez une autre langue. Vous pourrez la changer plus tard dans les Réglages.', unsupported: 'Obsydyn n’est pas encore disponible en {0}.', unsupLead: 'L’anglais est sélectionné. Vous pouvez choisir une autre langue.', keep: 'Garder {0}', other: 'Choisir une autre langue', pick: 'Choisissez votre langue', chosen: 'Obsydyn parlera {0}.', chosenLead: 'Vous pourrez la changer plus tard dans les Réglages.', cont: 'Continuer' },
  es: { title: 'Tu idioma', detected: 'Parece que hablas {0}.', keepLead: 'Mantenlo o elige otro idioma. Podrás cambiarlo más tarde en Ajustes.', unsupported: 'Obsydyn aún no está disponible en {0}.', unsupLead: 'Se ha elegido inglés. Puedes elegir otro idioma.', keep: 'Mantener {0}', other: 'Elegir otro idioma', pick: 'Elige tu idioma', chosen: 'Obsydyn hablará {0}.', chosenLead: 'Podrás cambiarlo más tarde en Ajustes.', cont: 'Continuar' },
  it: { title: 'La tua lingua', detected: 'Sembra che parli {0}.', keepLead: 'Mantienila o scegli un’altra lingua. Potrai cambiarla più tardi nelle Impostazioni.', unsupported: 'Obsydyn non è ancora disponibile in {0}.', unsupLead: 'È selezionato l’inglese. Puoi scegliere un’altra lingua.', keep: 'Mantieni {0}', other: 'Scegli un’altra lingua', pick: 'Scegli la tua lingua', chosen: 'Obsydyn parlerà {0}.', chosenLead: 'Potrai cambiarla più tardi nelle Impostazioni.', cont: 'Continua' },
  pt: { title: 'O seu idioma', detected: 'Parece que você fala {0}.', keepLead: 'Mantenha-o ou escolha outro idioma. Você pode mudar isso depois nas Configurações.', unsupported: 'O Obsydyn ainda não está disponível em {0}.', unsupLead: 'O inglês está selecionado. Você pode escolher outro idioma.', keep: 'Manter {0}', other: 'Escolher outro idioma', pick: 'Escolha o seu idioma', chosen: 'O Obsydyn falará {0}.', chosenLead: 'Você pode mudar isso depois nas Configurações.', cont: 'Continuar' },
  pl: { title: 'Twój język', detected: 'Wygląda na to, że używasz języka: {0}.', keepLead: 'Zachowaj go lub wybierz inny język. Możesz to zmienić później w Ustawieniach.', unsupported: 'Obsydyn nie jest jeszcze dostępny w języku: {0}.', unsupLead: 'Wybrano angielski. Możesz wybrać inny język.', keep: 'Zachowaj: {0}', other: 'Wybierz inny język', pick: 'Wybierz swój język', chosen: 'Obsydyn będzie używać języka: {0}.', chosenLead: 'Możesz to zmienić później w Ustawieniach.', cont: 'Dalej' },
}

export const lc = (lang: string, k: K, name = '') => (C[lang] ?? C.en)[k].replace('{0}', name)

/** What the PC speaks: the code if Obsydyn has it, the name of the language in the language itself, and its region. */
export function detect(langs: [string, string][]) {
  const tag = (typeof navigator !== 'undefined' && navigator.language) || 'en'
  const code = tag.slice(0, 2).toLowerCase()
  const best = pickLanguage(tag, langs.map(l => l[0]))
  const hit = langs.find(l => l[0] === best && (best !== 'en' || code === 'en'))
  const region = tag.split('-').find((p, i) => i > 0 && /^[A-Za-z]{2}$/.test(p))?.toUpperCase()
  const dn = (loc: string, type: 'language' | 'region', v: string) => { try { return new Intl.DisplayNames([loc], { type }).of(v) ?? v } catch { return v } }
  if (!hit) return { supported: false as const, code: 'en', name: dn('en', 'language', code) }
  const reg = region ? dn(hit[0], 'region', region) : ''
  return { supported: true as const, code: hit[0], name: reg ? `${hit[1]} (${reg})` : hit[1] }
}
