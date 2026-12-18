'use strict';
/* MatchPulse front end. Vanilla JS, no build step. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TZ = 'Africa/Dakar';

/* ---------------- translations ---------------- */
const I18N = {
  en: {
    skip: 'Skip to content', tagline: 'Football, decoded', signin: 'Sign in', join: 'Create account', signout: 'Sign out',
    nav_matches: 'Matches', nav_tips: 'Tips', nav_tables: 'Tables', nav_premium: 'Premium', nav_account: 'Account',
    h_matches: 'Matches', s_matches: 'Live scores and fixtures from real data. Times are Dakar (GMT).',
    h_tips: 'Tips', s_tips: 'Every win and every loss is counted. Nothing is hidden or edited.',
    h_tables: 'League tables', s_tables: 'Pick a competition to see its table.',
    h_premium: 'Go Premium', s_premium: 'Unlock every pick. Pay with Wave or Orange Money and we confirm on WhatsApp.',
    h_account: 'Your account',
    ph_search: 'Search team, league or country', ph_comp: 'Find another competition (3 letters)',
    f_top: 'Top leagues', f_all: 'All competitions', f_tips: 'With a tip',
    tf_all: 'All', tf_free: 'Free', tf_premium: 'Premium', tf_pending: 'Pending', tf_settled: 'Settled',
    now: 'Now', live: 'Live', today: 'Today', tip: 'Tip',
    st_PST: 'Postponed', st_CANC: 'Cancelled', st_SUSP: 'Suspended', st_INT: 'Interrupted', st_ABD: 'Abandoned', st_AWD: 'Awarded', st_WO: 'Walkover',
    no_matches: 'No matches here', no_matches_p: 'Try All competitions, another day, or clear the search.',
    no_live: 'No live match right now', no_live_p: 'Live matches appear here as soon as they kick off.',
    top_fallback: 'No top-league match on this day, so every competition is shown.',
    delayed: 'Live scores come from a free data plan and can be a few minutes late.', stale: 'Showing saved data. The live feed is slow right now.', wake: 'The server is waking up. The first load on free hosting can take up to a minute.',
    football_off: 'Match data is not available right now.', football_off_admin: 'Football data is not configured. Add FOOTBALL_DATA_KEY in Render > Environment.',
    retry: 'Try again', more: 'Show more', matches_n: '{n} matches',
    err_generic: 'Something went wrong.', err_network: 'No connection to the server. Check your internet and try again.', err_timeout: 'The server took too long to answer. Please try again.',
    analysis: 'Match analysis', close: 'Close', kickoff: 'Kick-off', this_tip: 'Our tip for this match', unlock_tip: 'Premium tip. Unlock it with a plan.',
    market: 'What the market says', implied: 'Market-implied chance, bookmaker margin removed. This is not our prediction.', odds_from: 'Odds from {b}',
    home: 'Home', draw: 'Draw', away: 'Away', over25: 'Over 2.5', under25: 'Under 2.5', btts_yes: 'Both score: yes', btts_no: 'Both score: no', no_odds: 'Odds are not available for this match.',
    form: 'Recent form', last5: 'Last {n}', goals_for: 'Goals scored per match', goals_ag: 'Goals conceded per match', o25: 'Matches over 2.5 goals', btts_t: 'Both teams scored', clean: 'Clean sheets',
    no_form: 'Not enough recent results.', recent_results: 'Recent results', h2h: 'Head-to-head', no_h2h: 'No recent meetings found.',
    partial: 'Some data is not available for this match. Nothing is estimated or invented.', updated: 'Updated {t}', analysis_disc: 'Historical data, not a promise of a result.',
    record: 'Track record', win_rate: 'Win rate', settled: 'Settled', wins: 'Wins', losses: 'Losses', voids: 'Void', last10: 'Last 10 results',
    no_record: 'No settled tips yet. The win rate appears after the first results.',
    pick: 'Pick', odds: 'Odds', confidence: 'Confidence', free: 'Free', premium_tag: 'Premium', pending: 'Pending', won: 'Won', lost: 'Lost', void: 'Void',
    final_score: 'Final score', auto_checked: 'checked automatically', locked_title: 'Premium pick', unlock: 'Unlock',
    trial_left: 'Free trial: {d} day(s) left', trial_over: 'Your free trial has ended. Go Premium to see every pick.', premium_until: 'Premium active until {d}',
    no_tips: 'No tips here yet', no_tips_p: 'New tips appear here as soon as they are published.',
    learn: 'How to read a tip',
    g1_t: '1. Check recent form', g1_p: 'Look at recent results, goals scored and conceded, and home versus away performance.',
    g2_t: '2. Compare the context', g2_p: 'Consider the competition, the importance of the match, team news and whether reliable data exists.',
    g3_t: '3. Understand the risk', g3_p: 'A probability is an estimate, not a promise. Avoid betting when the evidence is weak or unclear.',
    q1: 'Does MatchPulse guarantee winning bets?', a1: 'No. Football is uncertain. Analysis helps you understand the available information but cannot guarantee a result or remove the risk of losing money.',
    q2: 'Where do fixtures and scores come from?', a2: 'From football-data.org (free plan: 12 major competitions). Coverage and update speed depend on the competition and the data provider.',
    q3: 'What if the information is incomplete?', a3: 'Do not guess. Check the latest team news and official match information, or wait for reliable data.',
    q4: 'Can I use MatchPulse without placing a bet?', a4: 'Yes. You can use fixtures, live scores and tables simply to follow football.',
    team: 'Team', c_p: 'P', c_w: 'W', c_d: 'D', c_l: 'L', c_gd: 'GD', c_pts: 'Pts', c_form: 'Form', season: 'Season {y}', no_table: 'No table available for this competition.',
    z_up: 'Champions League / promotion', z_eu: 'European places', z_down: 'Relegation',
    search_hint: 'Type at least 3 letters.', no_results: 'No competition found.',
    premium_active: 'Premium active until {d}. Thank you!', perks_t: 'What you get',
    perk1: 'Every Premium pick, with odds and confidence', perk2: 'The full record, wins and losses', perk3: 'Pay with Wave or Orange Money, no card needed',
    one_month: '1 month', three_months: '3 months', twelve_months: '12 months', per_month: '{p} / month', save: 'Save {n}%',
    method: 'Payment method', pay_step1: 'Send exactly {a} with {m} to', pay_step2: 'Copy the transaction ID from the confirmation SMS.', pay_step3: 'Enter it below and send the request, then confirm on WhatsApp.',
    amount: 'Amount', copy: 'Copy', copied: 'Copied', tx_id: 'Transaction ID', tx_ph: 'From your payment SMS', payer: 'Number you paid from (optional)',
    submit_pay: 'Send payment request', need_account: 'Create a free account first, then come back to pay.', sent: 'Request sent. Confirm on WhatsApp so we can activate it faster.',
    open_wa: 'Confirm on WhatsApp', my_pay: 'Your payments', approved: 'Approved', rejected: 'Rejected', check_status: 'Check status', pay_note: 'Premium is activated after we check the payment manually.',
    wa_msg: 'Hello, I paid for MatchPulse Premium.\nName: {n}\nPhone: {p}\nPlan: {pl} ({a})\nMethod: {m}\nTransaction ID: {tx}',
    welcome: 'Create a free account to start your {d}-day trial.', name: 'Full name', phone: 'Phone number', phone_hint: 'Senegal numbers: 77 123 45 67, no +221 needed.', password: 'Password', pass_hint: 'At least 6 characters.',
    have_acc: 'Already a member? Sign in', new_here: 'New here? Create an account', st_premium: 'Premium', st_trial: 'Free trial', st_expired: 'Expired', trial_ends: 'Trial ends {d}',
    share: 'Share MatchPulse', link_copied: 'Link copied', ad: 'Advertisement',
    resp_t: 'Football first.', resp_p: 'For information and entertainment, 18+. Never chase losses, borrow to bet, or stake money you need for essentials.',
    e_login: 'Wrong phone number or password.', e_dup: 'This phone number already has an account. Sign in instead.', e_many: 'Too many attempts. Please wait a few minutes.',
    e_signup: 'Enter your name, a valid phone number and a password of at least 6 characters.', e_tx_dup: 'This transaction ID was already submitted.', e_tx: 'Choose a plan and enter the transaction ID from your payment SMS.',
    e_signin_first: 'Please sign in first.', e_admin_pw: 'Wrong admin password.',
    signed_in: 'Signed in', signed_out: 'Signed out',
    a_pay: 'Payments', a_tips: 'Tips', a_members: 'Members', a_tools: 'Tools', a_pw: 'Admin password', a_signin: 'Admin sign in',
    a_pending: 'To verify', a_history: 'History', a_none: 'Nothing here.', a_approve: 'Approve', a_reject: 'Reject', a_confirm: 'Tap again to confirm',
    a_check_money: 'Check the money in your Wave or Orange Money app (amount and transaction ID) before approving.',
    a_publish: 'Publish a tip', a_date: 'Date', a_load: 'Load fixtures', a_fixture: 'Fixture', a_market: 'Market', a_custom: 'Custom pick (settle by hand)', a_pick: 'Pick', a_league: 'League', a_match: 'Match',
    a_odds: 'Odds', a_conf: 'Confidence %', a_tier: 'Visible to', a_note: 'Short reasoning', a_kick: 'Kick-off', a_publish_btn: 'Publish', a_auto: 'Fixture tips settle themselves from the real final score (90 minutes).',
    a_manage: 'Manage tips', a_delete: 'Delete', a_result: 'Result', a_grant: 'Grant Premium manually', a_days: 'Days', a_grant_btn: 'Grant', a_api_left: 'API requests left this minute', a_check_now: 'Check results now',
    a_published: 'Tip published', a_done: 'Done', a_logout: 'Sign out of admin',
    m_home: 'Home win', m_draw: 'Draw', m_away: 'Away win', m_dc1x: 'Home or draw (1X)', m_dcx2: 'Away or draw (X2)', m_dc12: 'Either team wins (12)', m_over15: 'Over 1.5 goals', m_over25: 'Over 2.5 goals', m_over35: 'Over 3.5 goals', m_under25: 'Under 2.5 goals', m_under35: 'Under 3.5 goals', m_btts: 'Both teams to score', m_nobtts: 'Both teams not to score',
  },
  fr: {
    skip: 'Aller au contenu', tagline: 'Le football décrypté', signin: 'Connexion', join: 'Créer un compte', signout: 'Déconnexion',
    nav_matches: 'Matchs', nav_tips: 'Pronos', nav_tables: 'Classements', nav_premium: 'Premium', nav_account: 'Compte',
    h_matches: 'Matchs', s_matches: 'Scores en direct et calendrier à partir de données réelles. Heures de Dakar (GMT).',
    h_tips: 'Pronos', s_tips: 'Chaque victoire et chaque défaite est comptée. Rien n’est caché ni modifié.',
    h_tables: 'Classements', h_premium: 'Passer Premium', s_tables: 'Choisissez une compétition pour voir son classement.',
    s_premium: 'Débloquez tous les pronos. Payez avec Wave ou Orange Money et nous confirmons sur WhatsApp.',
    h_account: 'Votre compte',
    ph_search: 'Rechercher une équipe, une ligue ou un pays', ph_comp: 'Trouver une autre compétition (3 lettres)',
    f_top: 'Grandes compétitions', f_all: 'Toutes les compétitions', f_tips: 'Avec un prono',
    tf_all: 'Tous', tf_free: 'Gratuits', tf_premium: 'Premium', tf_pending: 'En attente', tf_settled: 'Terminés',
    now: 'Maintenant', live: 'Direct', today: 'Aujourd’hui', tip: 'Prono',
    st_PST: 'Reporté', st_CANC: 'Annulé', st_SUSP: 'Suspendu', st_INT: 'Interrompu', st_ABD: 'Abandonné', st_AWD: 'Attribué', st_WO: 'Forfait',
    no_matches: 'Aucun match ici', no_matches_p: 'Essayez « Toutes les compétitions », un autre jour, ou effacez la recherche.',
    no_live: 'Aucun match en direct', no_live_p: 'Les matchs en direct apparaissent ici dès le coup d’envoi.',
    top_fallback: 'Aucun match des grandes compétitions ce jour-là, toutes les compétitions sont affichées.',
    delayed: 'Les scores en direct viennent d’un plan gratuit et peuvent avoir quelques minutes de retard.', stale: 'Données enregistrées affichées. Le flux en direct est lent pour le moment.', wake: 'Le serveur se réveille. Le premier chargement peut prendre jusqu’à une minute.',
    football_off: 'Les données de match ne sont pas disponibles pour le moment.', football_off_admin: 'Les données football ne sont pas configurées. Ajoutez FOOTBALL_DATA_KEY dans Render > Environment.',
    retry: 'Réessayer', more: 'Voir plus', matches_n: '{n} matchs',
    err_generic: 'Une erreur est survenue.', err_network: 'Pas de connexion au serveur. Vérifiez votre internet et réessayez.', err_timeout: 'Le serveur met trop de temps à répondre. Réessayez.',
    analysis: 'Analyse du match', close: 'Fermer', kickoff: 'Coup d’envoi', this_tip: 'Notre prono pour ce match', unlock_tip: 'Prono Premium. Débloquez-le avec une offre.',
    market: 'Ce que dit le marché', implied: 'Probabilité implicite du marché, marge du bookmaker retirée. Ce n’est pas notre prédiction.', odds_from: 'Cotes de {b}',
    home: 'Domicile', draw: 'Nul', away: 'Extérieur', over25: 'Plus de 2,5', under25: 'Moins de 2,5', btts_yes: 'Les deux marquent : oui', btts_no: 'Les deux marquent : non', no_odds: 'Les cotes ne sont pas disponibles pour ce match.',
    form: 'Forme récente', last5: '{n} derniers', goals_for: 'Buts marqués par match', goals_ag: 'Buts encaissés par match', o25: 'Matchs à plus de 2,5 buts', btts_t: 'Les deux équipes ont marqué', clean: 'Matchs sans encaisser',
    no_form: 'Pas assez de résultats récents.', recent_results: 'Résultats récents', h2h: 'Confrontations directes', no_h2h: 'Aucune rencontre récente trouvée.',
    partial: 'Certaines données ne sont pas disponibles pour ce match. Rien n’est estimé ni inventé.', updated: 'Mis à jour {t}', analysis_disc: 'Données passées, pas une promesse de résultat.',
    record: 'Bilan', win_rate: 'Taux de réussite', settled: 'Terminés', wins: 'Gagnés', losses: 'Perdus', voids: 'Annulés', last10: '10 derniers résultats',
    no_record: 'Aucun prono terminé. Le taux apparaît après les premiers résultats.',
    pick: 'Pari', odds: 'Cote', confidence: 'Confiance', free: 'Gratuit', premium_tag: 'Premium', pending: 'En attente', won: 'Gagné', lost: 'Perdu', void: 'Annulé',
    final_score: 'Score final', auto_checked: 'vérifié automatiquement', locked_title: 'Prono Premium', unlock: 'Débloquer',
    trial_left: 'Essai gratuit : {d} jour(s) restant(s)', trial_over: 'Votre essai gratuit est terminé. Passez Premium pour voir tous les pronos.', premium_until: 'Premium actif jusqu’au {d}',
    no_tips: 'Aucun prono ici', no_tips_p: 'Les nouveaux pronos apparaissent ici dès leur publication.',
    learn: 'Comment lire un prono',
    g1_t: '1. Vérifier la forme récente', g1_p: 'Regardez les derniers résultats, les buts marqués et encaissés, et les performances à domicile et à l’extérieur.',
    g2_t: '2. Comparer le contexte', g2_p: 'Tenez compte de la compétition, de l’importance du match, des nouvelles des équipes et de la fiabilité des données.',
    g3_t: '3. Comprendre le risque', g3_p: 'Une probabilité est une estimation, pas une promesse. Évitez de parier quand les éléments sont faibles ou flous.',
    q1: 'MatchPulse garantit-il des paris gagnants ?', a1: 'Non. Le football est incertain. L’analyse aide à comprendre les informations disponibles mais ne peut garantir un résultat ni supprimer le risque de perdre de l’argent.',
    q2: 'D’où viennent les matchs et les scores ?', a2: 'De football-data.org (plan gratuit : 12 grandes compétitions). La couverture et la vitesse de mise à jour dépendent de la compétition et du fournisseur.',
    q3: 'Que faire si l’information est incomplète ?', a3: 'Ne devinez pas. Consultez les dernières nouvelles des équipes et les informations officielles, ou attendez des données fiables.',
    q4: 'Puis-je utiliser MatchPulse sans parier ?', a4: 'Oui. Vous pouvez suivre le calendrier, les scores en direct et les classements simplement pour suivre le football.',
    team: 'Équipe', c_p: 'J', c_w: 'G', c_d: 'N', c_l: 'P', c_gd: 'Diff', c_pts: 'Pts', c_form: 'Forme', season: 'Saison {y}', no_table: 'Aucun classement disponible pour cette compétition.',
    z_up: 'Ligue des champions / montée', z_eu: 'Places européennes', z_down: 'Relégation',
    search_hint: 'Tapez au moins 3 lettres.', no_results: 'Aucune compétition trouvée.',
    premium_active: 'Premium actif jusqu’au {d}. Merci !', perks_t: 'Ce que vous obtenez',
    perk1: 'Tous les pronos Premium, avec cote et confiance', perk2: 'Le bilan complet, gains et pertes', perk3: 'Paiement par Wave ou Orange Money, sans carte',
    one_month: '1 mois', three_months: '3 mois', twelve_months: '12 mois', per_month: '{p} / mois', save: 'Économisez {n}%',
    method: 'Moyen de paiement', pay_step1: 'Envoyez exactement {a} par {m} au', pay_step2: 'Copiez l’ID de transaction du SMS de confirmation.', pay_step3: 'Saisissez-le ci-dessous, envoyez la demande, puis confirmez sur WhatsApp.',
    amount: 'Montant', copy: 'Copier', copied: 'Copié', tx_id: 'ID de transaction', tx_ph: 'Depuis votre SMS de paiement', payer: 'Numéro utilisé pour payer (facultatif)',
    submit_pay: 'Envoyer la demande de paiement', need_account: 'Créez d’abord un compte gratuit, puis revenez payer.', sent: 'Demande envoyée. Confirmez sur WhatsApp pour une activation plus rapide.',
    open_wa: 'Confirmer sur WhatsApp', my_pay: 'Vos paiements', approved: 'Validé', rejected: 'Refusé', check_status: 'Vérifier le statut', pay_note: 'Le Premium est activé après vérification manuelle du paiement.',
    wa_msg: 'Bonjour, j’ai payé le Premium MatchPulse.\nNom : {n}\nTéléphone : {p}\nOffre : {pl} ({a})\nMoyen : {m}\nID de transaction : {tx}',
    welcome: 'Créez un compte gratuit pour démarrer votre essai de {d} jours.', name: 'Nom complet', phone: 'Numéro de téléphone', phone_hint: 'Numéros sénégalais : 77 123 45 67, sans +221.', password: 'Mot de passe', pass_hint: '6 caractères minimum.',
    have_acc: 'Déjà membre ? Connectez-vous', new_here: 'Nouveau ? Créez un compte', st_premium: 'Premium', st_trial: 'Essai gratuit', st_expired: 'Expiré', trial_ends: 'Fin de l’essai : {d}',
    share: 'Partager MatchPulse', link_copied: 'Lien copié', ad: 'Publicité',
    resp_t: 'Le football avant tout.', resp_p: 'À titre d’information et de divertissement, 18+. Ne cherchez jamais à récupérer vos pertes, n’empruntez pas pour parier et ne misez pas l’argent nécessaire à l’essentiel.',
    e_login: 'Numéro ou mot de passe incorrect.', e_dup: 'Ce numéro a déjà un compte. Connectez-vous.', e_many: 'Trop de tentatives. Patientez quelques minutes.',
    e_signup: 'Saisissez votre nom, un numéro valide et un mot de passe de 6 caractères minimum.', e_tx_dup: 'Cet ID de transaction a déjà été envoyé.', e_tx: 'Choisissez une offre et saisissez l’ID de transaction de votre SMS de paiement.',
    e_signin_first: 'Connectez-vous d’abord.', e_admin_pw: 'Mot de passe admin incorrect.',
    signed_in: 'Connecté', signed_out: 'Déconnecté',
    a_pay: 'Paiements', a_tips: 'Pronos', a_members: 'Membres', a_tools: 'Outils', a_pw: 'Mot de passe admin', a_signin: 'Connexion admin',
    a_pending: 'À vérifier', a_history: 'Historique', a_none: 'Rien ici.', a_approve: 'Valider', a_reject: 'Refuser', a_confirm: 'Touchez encore pour confirmer',
    a_check_money: 'Vérifiez l’argent dans votre application Wave ou Orange Money (montant et ID de transaction) avant de valider.',
    a_publish: 'Publier un prono', a_date: 'Date', a_load: 'Charger les matchs', a_fixture: 'Match', a_market: 'Marché', a_custom: 'Pari libre (résultat à la main)', a_pick: 'Pari', a_league: 'Compétition', a_match: 'Match',
    a_odds: 'Cote', a_conf: 'Confiance %', a_tier: 'Visible pour', a_note: 'Court argumentaire', a_kick: 'Coup d’envoi', a_publish_btn: 'Publier', a_auto: 'Les pronos liés à un match se valident seuls d’après le vrai score final (90 minutes).',
    a_manage: 'Gérer les pronos', a_delete: 'Supprimer', a_result: 'Résultat', a_grant: 'Accorder le Premium à la main', a_days: 'Jours', a_grant_btn: 'Accorder', a_api_left: 'Requêtes API restantes cette minute', a_check_now: 'Vérifier les résultats',
    a_published: 'Prono publié', a_done: 'Fait', a_logout: 'Quitter l’admin',
    m_home: 'Victoire domicile', m_draw: 'Match nul', m_away: 'Victoire extérieur', m_dc1x: 'Domicile ou nul (1X)', m_dcx2: 'Extérieur ou nul (X2)', m_dc12: 'Une équipe gagne (12)', m_over15: 'Plus de 1,5 buts', m_over25: 'Plus de 2,5 buts', m_over35: 'Plus de 3,5 buts', m_under25: 'Moins de 2,5 buts', m_under35: 'Moins de 3,5 buts', m_btts: 'Les deux équipes marquent', m_nobtts: 'Les deux équipes ne marquent pas',
  },
};
const SERVER_ERR = {
  'Wrong phone or password.': 'e_login', 'This phone number already has an account.': 'e_dup', 'Too many attempts. Try later.': 'e_many',
  'Name, valid phone and a password of 6+ characters are required.': 'e_signup', 'This transaction ID was already submitted.': 'e_tx_dup',
  'Choose a plan, a method and enter the transaction ID from your payment SMS.': 'e_tx', 'Sign in first.': 'e_signin_first', 'Wrong admin password.': 'e_admin_pw',
};
let lang = store.get('mp-lang') || ((navigator.language || '').toLowerCase().startsWith('fr') ? 'fr' : 'en');
const t = (k, v) => String((I18N[lang][k] ?? I18N.en[k] ?? k)).replace(/\{(\w+)\}/g, (_, x) => (v && v[x] !== undefined ? v[x] : ''));
const hasT = (k) => (I18N[lang][k] ?? I18N.en[k]) !== undefined;
const errText = (e) => (SERVER_ERR[e.message] ? t(SERVER_ERR[e.message]) : e.message);
const loc = () => (lang === 'fr' ? 'fr-FR' : 'en-GB');

/* ---------------- helpers ---------------- */
const fmtCache = {};
function fmt(ms, o, zone = TZ) {
  const key = lang + JSON.stringify(o) + zone;
  return (fmtCache[key] = fmtCache[key] || new Intl.DateTimeFormat(loc(), { timeZone: zone, ...o })).format(ms);
}
const dayStr = (ms = Date.now()) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const money = (n) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ') + ' ' + (S.cfg.currency || 'FCFA');
const logoOk = (u) => /^https:\/\/crests\.football-data\.org\//.test(u || '');
const crest = (u, cls = '') => (logoOk(u) ? `<img class="crest ${cls}" loading="lazy" alt="" src="${esc(u)}">` : '');
const leagueLogo = (id) => { const l = (S.cfg.topLeagues || []).find((x) => Number(x.id) === Number(id)); return l && l.logo ? l.logo : ''; };
const ico = (n, c = '') => `<svg class="ico ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const initials = (n) => (String(n || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('') || '?').toUpperCase();
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600); }
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const a = document.createElement('textarea'); a.value = text; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); } catch {} a.remove(); }
  toast(t('copied'));
}

/* ---------------- state ---------------- */
const S = {
  cfg: { plans: {}, payNumbers: {}, topLeagues: [], markets: [], footballEnabled: true, currency: 'FCFA' },
  me: null, admin: false, view: 'matches',
  day: dayStr(), live: false, filter: 'top', q: '', fx: [], fxErr: null, fxLoading: false, fxStale: false, fxSeq: 0, fxTimer: null, groupLimit: 30,
  tips: [], stats: null, tipFilter: 'all', tipByFx: new Map(),
  tableId: null, leagueHits: [],
  plan: 'monthly', method: 'wave', myReqs: [], lastReq: null,
  adminTab: 'pay', adminFx: [], adminFxSel: null, adminData: null,
};

/* ---------------- network ---------------- */
let pending = 0, wakeTimer = null;
function wakeOn() { pending++; if (!wakeTimer) wakeTimer = setTimeout(() => { const w = $('#wake'); w.textContent = t('wake'); w.hidden = false; }, 4000); }
function wakeOff() { pending = Math.max(0, pending - 1); if (!pending) { clearTimeout(wakeTimer); wakeTimer = null; $('#wake').hidden = true; } }
async function api(path, body) {
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 45000);
  wakeOn();
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch('/api/' + path, { method: body !== undefined ? 'POST' : 'GET', headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, credentials: 'same-origin', body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal });
        let d = {}; try { d = await r.json(); } catch {}
        if (!r.ok) { const e = new Error(d.error || t('err_generic')); e.status = r.status; throw e; }
        return d;
      } catch (e) { if (e.status || e.name === 'AbortError' || body !== undefined || attempt >= 1) throw e; await sleep(1500); }
    }
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(t('err_timeout'));
    if (!e.status) throw new Error(t('err_network'));
    throw e;
  } finally { clearTimeout(to); wakeOff(); }
}

/* ---------------- static text, theme, language ---------------- */
function applyStatic() {
  document.documentElement.lang = lang;
  $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $('#lang-en').setAttribute('aria-pressed', String(lang === 'en')); $('#lang-fr').setAttribute('aria-pressed', String(lang === 'fr'));
  $('#year').textContent = new Date().getFullYear();
  paintAccountBtn(); paintAuthTexts();
}
function effectiveTheme() { const a = document.documentElement.getAttribute('data-theme'); return a || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); }
function paintThemeBtn() { const dark = effectiveTheme() === 'dark'; $('#themeBtn').innerHTML = ico(dark ? 'sun' : 'moon'); $('#themeBtn').setAttribute('aria-label', dark ? 'Light theme' : 'Dark theme'); document.querySelector('meta[name=theme-color]').content = dark ? '#09111B' : '#0D1B2A'; }
function setTheme(v) { document.documentElement.setAttribute('data-theme', v); store.set('mp-theme', v); paintThemeBtn(); }
function setLang(l) { lang = l; store.set('mp-lang', l); applyStatic(); renderDays(); renderView(); renderRail(); }

/* ---------------- routing ---------------- */
const VIEWS = ['matches', 'tips', 'tables', 'premium', 'account', 'admin'];
function route() {
  let v = location.hash.slice(1); if (!VIEWS.includes(v)) v = 'matches';
  S.view = v;
  VIEWS.forEach((x) => { $('#v-' + x).hidden = x !== v; });
  $$('#tabs [data-view]').forEach((b) => b.setAttribute('aria-current', b.dataset.view === v ? 'page' : 'false'));
  window.scrollTo(0, 0);
  clearInterval(S.fxTimer);
  renderView();
}
function go(v) { if (location.hash === '#' + v) route(); else location.hash = v; }
function renderView() { ({ matches: viewMatches, tips: viewTips, tables: viewTables, premium: viewPremium, account: viewAccount, admin: viewAdmin })[S.view](); }

/* ---------------- core data (me, tips, stats) ---------------- */
async function refreshCore() {
  const [me, tips, stats] = await Promise.allSettled([api('me'), api('predictions'), api('stats')]);
  if (me.status === 'fulfilled') { S.me = me.value.user; S.admin = me.value.admin; }
  if (tips.status === 'fulfilled') { S.tips = tips.value.predictions || []; S.tipByFx = new Map(S.tips.filter((p) => p.fixtureId).map((p) => [String(p.fixtureId), p])); }
  if (stats.status === 'fulfilled') S.stats = stats.value;
  paintAccountBtn(); renderRail();
  if (['tips', 'premium', 'account'].includes(S.view)) renderView();
  if (S.view === 'matches') paintFixtures();
}
function paintAccountBtn() {
  const b = $('#acctBtn');
  if (S.me) { b.className = 'chipbtn'; b.innerHTML = `<span class="avatar">${esc(initials(S.me.name))}</span><span class="hide-sm" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(S.me.name.split(' ')[0])}</span>`; }
  else { b.className = 'chipbtn primary'; b.innerHTML = `<span>${esc(t('signin'))}</span>`; }
}
const statusText = (u) => (u.status === 'premium' ? t('premium_until', { d: fmt(u.premiumUntil, { day: 'numeric', month: 'long', year: 'numeric' }) }) : u.status === 'trial' ? t('trial_left', { d: Math.max(1, Math.ceil((u.trialEnds - Date.now()) / 86400000)) }) : t('trial_over'));

/* ================= MATCHES ================= */
const LIVE_ST = ['1H', '2H', 'ET', 'P', 'LIVE', 'BT'];
function renderDays() {
  const today = dayStr();
  const days = [-1, 0, 1, 2, 3, 4, 5].map((n) => addDays(today, n));
  $('#days').innerHTML = `<button class="day live" data-day="live" aria-pressed="${S.live}"><small>${esc(t('now'))}</small><b><span class="pulse"></span>${esc(t('live'))}</b></button>` +
    days.map((d) => {
      const dt = new Date(d + 'T12:00:00Z');
      const wd = d === today ? t('today') : fmt(dt, { weekday: 'short' }, 'UTC');
      return `<button class="day" data-day="${d}" aria-pressed="${!S.live && S.day === d}"><small>${esc(wd)}</small><b>${esc(fmt(dt, { day: 'numeric', month: 'short' }, 'UTC'))}</b></button>`;
    }).join('');
  const sel = $('#days [aria-pressed="true"]'); if (sel && sel.scrollIntoView) sel.scrollIntoView({ inline: 'center', block: 'nearest' });
}
function viewMatches() { renderDays(); $$('#fxFilters [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === S.filter))); loadFixtures(); renderRail(); }
async function loadFixtures(quiet) {
  const seq = ++S.fxSeq;
  clearInterval(S.fxTimer);
  if (!S.cfg.footballEnabled) { S.fx = []; S.fxErr = S.admin ? t('football_off_admin') : t('football_off'); paintFixtures(); return; }
  if (!quiet) { S.fxLoading = true; paintFixtures(); }
  try {
    const d = S.live ? await api('football/live') : await api('football/fixtures?date=' + S.day);
    if (seq !== S.fxSeq) return;
    S.fx = d.fixtures || []; S.fxStale = !!d.stale; S.fxErr = null;
  } catch (e) { if (seq !== S.fxSeq) return; if (!quiet || !S.fx.length) { S.fx = []; S.fxErr = e.message; } }
  S.fxLoading = false; paintFixtures();
  if (S.view === 'matches' && (S.live || S.day === dayStr())) S.fxTimer = setInterval(() => { if (!document.hidden && S.view === 'matches') loadFixtures(true); }, S.live ? 45000 : 120000);
}
function timeCell(f) {
  const s = f.status;
  if (LIVE_ST.includes(s)) return `<span class="fx-time live">${f.elapsed ? esc(f.elapsed) + '’' : 'LIVE'}</span>`;
  if (s === 'HT') return '<span class="fx-time live">HT</span>';
  if (['FT', 'AET', 'PEN'].includes(s)) return `<span class="fx-time">${s}</span>`;
  if (s === 'NS' || s === 'TBD') return `<span class="fx-time">${esc(fmt(f.kickoff, { hour: '2-digit', minute: '2-digit', hour12: false }))}</span>`;
  return `<span class="fx-time">${esc(hasT('st_' + s) ? t('st_' + s) : s)}</span>`;
}
function fxRow(f) {
  const g = f.goals || {}, has = g.home != null;
  const tip = S.tipByFx.get(String(f.id));
  return `<button class="fx" data-fx="${Number(f.id)}">${timeCell(f)}
    <span class="fx-teams"><span class="tm">${crest(f.home.logo)}<b>${esc(f.home.name)}</b></span><span class="tm">${crest(f.away.logo)}<b>${esc(f.away.name)}</b></span></span>
    <span class="fx-goals"><b>${has ? esc(g.home) : '–'}</b><b>${has ? esc(g.away) : '–'}</b></span>
    <span class="fx-go">${tip ? `<span class="tipdot">${esc(t('tip'))}</span>` : ''}${ico('chev', 'sm')}</span></button>`;
}
function paintFixtures() {
  if (S.view !== 'matches') return;
  const box = $('#fxList'), note = $('#fxNote');
  const topIdx = new Map((S.cfg.topLeagues || []).map((l, i) => [l.id, i]));
  if (S.fxLoading && !S.fx.length) { box.innerHTML = [1, 2].map(() => `<div class="league"><div class="league-h">&nbsp;</div>${'<div class="sk"></div>'.repeat(3)}</div>`).join(''); note.innerHTML = ''; return; }
  if (S.fxErr) { note.innerHTML = ''; box.innerHTML = `<div class="banner err" role="alert"><div><b>${esc(S.fxErr)}</b><div style="margin-top:8px"><button class="btn sm" data-act="reload-fx">${ico('refresh', 'sm')} ${esc(t('retry'))}</button></div></div></div>`; return; }
  const q = S.q.trim().toLowerCase();
  let list = S.fx.filter((f) => !q || (f.home.name + ' ' + f.away.name + ' ' + f.league.name + ' ' + f.league.country).toLowerCase().includes(q));
  let notes = (S.fxStale ? `<div class="banner info">${esc(t('stale'))}</div>` : '') + (S.live ? `<div class="banner info">${esc(t('delayed'))}</div>` : '');
  if (S.filter === 'tips') list = list.filter((f) => S.tipByFx.has(String(f.id)));
  else if (S.filter === 'top' && !S.live) {
    const top = list.filter((f) => topIdx.has(f.league.id));
    if (top.length) list = top; else if (list.length) notes += `<div class="banner info">${esc(t('top_fallback'))}</div>`;
  }
  note.innerHTML = notes;
  if (!list.length) { box.innerHTML = `<div class="empty"><b>${esc(S.live ? t('no_live') : t('no_matches'))}</b>${esc(S.live ? t('no_live_p') : t('no_matches_p'))}</div>`; return; }
  const groups = new Map();
  for (const f of list) { if (!groups.has(f.league.id)) groups.set(f.league.id, { l: f.league, items: [] }); groups.get(f.league.id).items.push(f); }
  const sorted = [...groups.values()].sort((a, b) => {
    const ai = topIdx.has(a.l.id) ? topIdx.get(a.l.id) : 999, bi = topIdx.has(b.l.id) ? topIdx.get(b.l.id) : 999;
    return ai - bi || (a.l.country + a.l.name).localeCompare(b.l.country + b.l.name);
  });
  const shown = sorted.slice(0, S.groupLimit);
  box.innerHTML = shown.map((g) => `<section class="league" aria-label="${esc(g.l.name)}"><div class="league-h">${crest(g.l.logo)}<span>${esc(g.l.country)} · ${esc(g.l.name)}</span><small>${g.items.length}</small></div>${g.items.sort((a, b) => a.kickoff - b.kickoff).map(fxRow).join('')}</section>`).join('') +
    (sorted.length > shown.length ? `<div style="text-align:center;margin:6px 0 16px"><button class="btn" data-act="more-groups">${esc(t('more'))} (${sorted.length - shown.length})</button></div>` : '');
}

/* side rail (desktop) */
function renderRail() {
  const r = $('#rail'); if (!r) return;
  const u = S.me;
  const status = !u ? `<h3>${esc(t('st_trial'))}</h3><p class="muted" style="margin-bottom:12px">${esc(t('welcome', { d: S.cfg.trialDays || 3 }))}</p><button class="btn primary block" data-act="auth-up">${esc(t('join'))}</button>`
    : `<h3>${esc(t('st_' + u.status))}</h3><p class="muted" style="margin-bottom:12px">${esc(statusText(u))}</p>${u.status === 'premium' ? '' : `<button class="btn gold block" data-act="go-premium">${ico('crown', 'sm')} ${esc(t('nav_premium'))}</button>`}`;
  const tips = S.tips.slice(0, 3).map((p) => `<div class="reqrow"><span style="min-width:0"><b>${esc(p.match)}</b><br><span class="muted">${p.locked && p.pick === undefined ? esc(t('locked_title')) : esc(p.pick || '')}</span></span><span class="tag ${p.result === 'win' ? 'win' : p.result === 'loss' ? 'loss' : p.locked ? 'gold' : ''}">${p.locked && p.pick === undefined ? ico('lock', 'sm') : esc(resText(p.result))}</span></div>`).join('');
  const st = S.stats;
  r.innerHTML = `<div class="card">${status}</div>
    <div class="card"><h3>${esc(t('h_tips'))}</h3>${tips || `<p class="muted">${esc(t('no_tips_p'))}</p>`}<div style="margin-top:12px"><button class="btn sm block" data-act="go-tips">${esc(t('h_tips'))}</button></div></div>
    ${st ? `<div class="card"><h3>${esc(t('win_rate'))}</h3><div class="record"><div class="rate">${st.rate == null ? '–' : st.rate + '<small>%</small>'}</div><div class="muted">${esc(t('settled'))}: <b>${st.settled}</b></div></div></div>` : ''}`;
}
const resText = (r) => ({ win: t('won'), loss: t('lost'), void: t('void'), pending: t('pending') }[r] || r);

/* ---------- analysis sheet ---------- */
function openAnalysis(id) {
  const dlg = $('#sheet'), body = $('#sheetBody');
  const known = S.fx.find((f) => f.id === id);
  body.innerHTML = (known ? vsHead(known) : '') + `<div class="sk" style="margin-top:12px;height:90px;border-radius:12px"></div><div class="sk" style="height:140px;border-radius:12px;margin-top:10px"></div>`;
  if (!dlg.open) dlg.showModal();
  loadAnalysis(id);
}
async function loadAnalysis(id) {
  const body = $('#sheetBody');
  try { const d = await api('football/analysis?fixture=' + id); body.innerHTML = analysisHtml(d); }
  catch (e) { body.innerHTML = `<div class="banner err" role="alert"><div><b>${esc(e.message)}</b><div style="margin-top:8px"><button class="btn sm" data-act="retry-analysis" data-id="${id}">${ico('refresh', 'sm')} ${esc(t('retry'))}</button></div></div></div>`; }
}
function vsHead(f) {
  const g = f.goals || {}, has = g.home != null;
  const live = LIVE_ST.includes(f.status) || f.status === 'HT';
  const board = has ? `${esc(g.home)} – ${esc(g.away)}<small>${esc(live ? (f.elapsed ? f.elapsed + '’' : f.status) : f.status)}</small>` : `${esc(fmt(f.kickoff, { hour: '2-digit', minute: '2-digit', hour12: false }))}<small>${esc(fmt(f.kickoff, { day: 'numeric', month: 'short' }))}</small>`;
  return `<div class="muted" style="font-size:13px;text-align:center">${esc(f.league.country)} · ${esc(f.league.name)}${f.round ? ' · ' + esc(f.round) : ''}</div>
    <div class="vs-head"><div class="t">${crest(f.home.logo, 'lg')}<span>${esc(f.home.name)}</span></div><div class="board" style="text-align:center">${board}</div><div class="t">${crest(f.away.logo, 'lg')}<span>${esc(f.away.name)}</span></div></div>`;
}
function formBlock(team) {
  const rec = (team.recent || []).slice().sort((a, b) => a.date - b.date);
  const tr = team.trends;
  const head = `<div class="row" style="margin:14px 0 8px">${crest(team.logo)}<b>${esc(team.name)}</b></div>`;
  if (!tr) return head + `<p class="muted">${esc(t('no_form'))}</p>`;
  return head + `<div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="formdots" aria-label="${esc(t('form'))}">${rec.map((r) => `<span class="fd ${r.result}">${r.result}</span>`).join('')}</span><span class="muted" style="font-size:13px">${esc(t('last5', { n: tr.played }))}</span></div>
    <div class="two">
      <div class="stat"><small>${esc(t('goals_for'))}</small><b>${team.goals.scored}</b></div><div class="stat"><small>${esc(t('goals_ag'))}</small><b>${team.goals.conceded}</b></div>
      <div class="stat"><small>${esc(t('o25'))}</small><b>${tr.over25}/${tr.played}</b></div><div class="stat"><small>${esc(t('btts_t'))}</small><b>${tr.btts}/${tr.played}</b></div>
    </div>
    <div class="stat" style="margin-top:10px"><small>${esc(t('clean'))}</small><b>${tr.cleanSheets}/${tr.played}</b></div>`;
}
const resRows = (rows, teamName) => (rows && rows.length) ? rows.slice().sort((a, b) => b.date - a.date).map((r) => `<div class="res"><time>${esc(fmt(r.date, { day: '2-digit', month: 'short' }))}</time><span>${esc(r.home)} <b>${esc(r.homeGoals)}–${esc(r.awayGoals)}</b> ${esc(r.away)}</span>${teamName ? `<span class="tag ${r.result === 'W' ? 'win' : r.result === 'L' ? 'loss' : ''}">${r.result}</span>` : ''}</div>`).join('') : '';
function analysisHtml(d) {
  const f = d.fixture; let h = vsHead(f);
  const tip = S.tipByFx.get(String(f.id));
  if (tip) {
    const locked = tip.locked && tip.pick === undefined;
    h += `<div class="sec">${esc(t('this_tip'))}</div>` + (locked
      ? `<div class="slip locked"><div class="slip-main"><div class="row">${ico('lock')}<b>${esc(t('unlock_tip'))}</b></div><div style="margin-top:10px"><button class="btn gold sm" data-act="unlock">${esc(t('unlock'))}</button></div></div></div>`
      : `<div class="slip"><div class="slip-main"><div class="pick">${esc(tip.pick)}</div><div class="kv" style="margin-top:6px">${tip.odds ? `<span>${esc(t('odds'))} <b>${esc(tip.odds)}</b></span>` : ''}${tip.confidence ? `<span>${esc(t('confidence'))} <b>${esc(tip.confidence)}%</b></span>` : ''}</div>${tip.note ? `<p class="muted" style="margin-top:8px;font-size:14px">${esc(tip.note)}</p>` : ''}</div></div>`);
  }
  const o = d.odds;
  h += `<div class="sec">${esc(t('market'))}</div>`;
  if (o) {
    if (o.implied) h += `<div class="prob"><div><b>${o.implied.home}%</b><small>${esc(t('home'))}</small></div><div><b>${o.implied.draw}%</b><small>${esc(t('draw'))}</small></div><div><b>${o.implied.away}%</b><small>${esc(t('away'))}</small></div></div>
      <div class="probbar" aria-hidden="true"><i style="width:${o.implied.home}%;background:var(--pitch)"></i><i style="width:${o.implied.draw}%;background:var(--line-2)"></i><i style="width:${o.implied.away}%;background:var(--blue)"></i></div><p class="muted" style="font-size:12.5px">${esc(t('implied'))}</p>`;
    const chips = [[t('home'), o.home], [t('draw'), o.draw], [t('away'), o.away], [t('over25'), o.over25], [t('under25'), o.under25], [t('btts_yes'), o.bttsYes], [t('btts_no'), o.bttsNo]].filter((x) => x[1]);
    h += `<div class="row" style="margin-top:10px">${chips.map((c) => `<span class="tag">${esc(c[0])} <b style="color:var(--ink)">${esc(c[1])}</b></span>`).join('')}</div><p class="muted" style="font-size:12.5px;margin-top:6px">${esc(t('odds_from', { b: o.bookmaker }))}</p>`;
  } else h += `<p class="muted">${esc(t('no_odds'))}</p>`;
  h += `<div class="sec">${esc(t('form'))}</div>${formBlock(d.home)}${formBlock(d.away)}`;
  const hr = resRows(d.home.recent, true), ar = resRows(d.away.recent, true);
  if (hr || ar) h += `<div class="sec">${esc(t('recent_results'))}</div>${hr ? `<b style="font-size:14px">${esc(d.home.name)}</b>${hr}` : ''}${ar ? `<b style="font-size:14px;display:block;margin-top:12px">${esc(d.away.name)}</b>${ar}` : ''}`;
  h += `<div class="sec">${esc(t('h2h'))}</div>` + (d.h2h && d.h2h.length ? resRows(d.h2h, false) : `<p class="muted">${esc(t('no_h2h'))}</p>`);
  if (d.notes && d.notes.length) h += `<div class="banner info" style="margin-top:16px">${esc(t('partial'))}${S.admin ? '<br><small>' + d.notes.map(esc).join('<br>') + '</small>' : ''}</div>`;
  h += `<p class="muted" style="font-size:12.5px;margin-top:16px">${esc(t('updated', { t: fmt(d.updatedAt, { hour: '2-digit', minute: '2-digit' }) }))} · ${esc(d.source || 'football-data.org')} · ${esc(t('analysis_disc'))}</p>`;
  return h;
}

/* ================= TIPS ================= */
function recordCard() {
  const st = S.stats;
  if (!st || !st.settled) return `<div class="card" style="margin-bottom:14px"><h3>${esc(t('record'))}</h3><p class="muted">${esc(t('no_record'))}</p></div>`;
  const dots = (st.recent || []).slice().reverse().map((r) => `<i class="dot ${r}" title="${esc(resText(r))}"></i>`).join('');
  return `<div class="card" style="margin-bottom:14px"><h3>${esc(t('record'))}</h3><div class="record"><div><div class="rate">${st.rate}<small>%</small></div><div class="muted" style="font-size:13px;margin-top:4px">${esc(t('win_rate'))}</div></div>
    <div><div class="counts"><span><b style="color:var(--win)">${st.wins}</b>${esc(t('wins'))}</span><span><b style="color:var(--loss)">${st.losses}</b>${esc(t('losses'))}</span><span><b>${st.voids || 0}</b>${esc(t('voids'))}</span></div><div class="dots" aria-label="${esc(t('last10'))}">${dots}</div></div></div></div>`;
}
function slip(p) {
  const res = p.result || 'pending';
  const meta = `<div class="slip-meta"><span>${esc(p.league || p.sport)}</span><span>${esc(fmt(p.kickoff, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span><span class="tag ${p.tier === 'premium' ? 'gold' : ''}">${esc(t(p.tier === 'premium' ? 'premium_tag' : 'free'))}</span></div>`;
  if (p.locked && p.pick === undefined)
    return `<article class="slip locked"><div class="slip-main">${meta}<div class="slip-match">${esc(p.match)}</div></div><div class="slip-stub"><span class="row" style="gap:8px">${ico('lock')}<b>${esc(t('locked_title'))}</b></span><button class="btn gold sm" data-act="unlock">${esc(t('unlock'))}</button></div></article>`;
  return `<article class="slip ${res}"><div class="slip-main">${meta}<div class="slip-match">${esc(p.match)}</div>${p.note ? `<p class="muted" style="margin-top:8px;font-size:14px">${esc(p.note)}</p>` : ''}</div>
    <div class="slip-stub"><div><div class="muted" style="font-size:12px;text-transform:uppercase;letter-spacing:.06em">${esc(t('pick'))}</div><div class="pick">${esc(p.pick)}</div>${p.finalScore ? `<div class="muted" style="font-size:12.5px">${esc(t('final_score'))}: <b>${esc(p.finalScore)}</b>${p.auto ? ' · ' + esc(t('auto_checked')) : ''}</div>` : ''}</div>
    <div class="kv">${p.odds ? `<span>${esc(t('odds'))} <b>${esc(p.odds)}</b></span>` : ''}${p.confidence ? `<span class="row" style="gap:8px">${esc(t('confidence'))} <b>${esc(p.confidence)}%</b><span class="meter" style="width:60px"><i style="width:${Number(p.confidence)}%"></i></span></span>` : ''}</div>
    <span class="tag ${res === 'win' ? 'win' : res === 'loss' ? 'loss' : ''}">${esc(resText(res))}</span></div></article>`;
}
function viewTips() {
  const u = S.me;
  let head = '';
  if (u && u.status !== 'premium') head += `<div class="banner ${u.status === 'trial' ? 'ok' : 'err'}"><div><b>${esc(statusText(u))}</b>${u.status === 'trial' ? '' : ''} <button class="btn sm gold" style="margin-left:6px" data-act="go-premium">${esc(t('nav_premium'))}</button></div></div>`;
  $('#tipsHead').innerHTML = head + recordCard();
  $$('#tipFilters [data-tf]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tf === S.tipFilter)));
  const f = S.tipFilter;
  const list = S.tips.filter((p) => f === 'all' || (f === 'free' && p.tier === 'free') || (f === 'premium' && p.tier === 'premium') || (f === 'pending' && p.result === 'pending') || (f === 'settled' && p.result !== 'pending'));
  $('#tipsList').innerHTML = list.length ? list.map(slip).join('') : `<div class="empty"><b>${esc(t('no_tips'))}</b>${esc(t('no_tips_p'))}</div>`;
  $('#faq').innerHTML = [1, 2, 3].map((i) => `<details class="acc"><summary>${esc(t('g' + i + '_t'))}</summary><p>${esc(t('g' + i + '_p'))}</p></details>`).join('') + [1, 2, 3, 4].map((i) => `<details class="acc"><summary>${esc(t('q' + i))}</summary><p>${esc(t('a' + i))}</p></details>`).join('');
}

/* ================= TABLES ================= */
function viewTables() {
  const lg = S.cfg.topLeagues || [];
  $('#leagueChips').innerHTML = lg.map((l) => `<button class="chip" data-league="${l.id}" aria-pressed="${S.tableId === l.id}"><img alt="" loading="lazy" src="${leagueLogo(l.id)}">${esc(l.name)}</button>`).join('');
  $('#leagueResults').innerHTML = S.leagueHits.map((l) => `<button class="chip" data-league="${l.id}">${crest(l.logo)}${esc(l.name)} · ${esc(l.country || '')}</button>`).join('');
  if (!S.tableId && lg.length && S.cfg.footballEnabled) loadTable(lg[0].id);
  else if (S.tableId) loadTable(S.tableId, true);
  else if (!S.cfg.footballEnabled) $('#tableOut').innerHTML = `<div class="banner err">${esc(S.admin ? t('football_off_admin') : t('football_off'))}</div>`;
}
async function loadTable(id) {
  S.tableId = id;
  $$('#leagueChips [data-league]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.league) === id)));
  const out = $('#tableOut'); out.innerHTML = `<div class="card"><div class="sk" style="height:300px;border-radius:12px;border:0"></div></div>`;
  try {
    const d = await api('football/standings?league=' + id);
    if (S.tableId !== id) return;
    if (!d.groups || !d.groups.length) { out.innerHTML = `<div class="empty"><b>${esc(t('no_table'))}</b></div>`; return; }
    const zone = (x) => { const s = String(x || ''); return /relegation/i.test(s) ? 'z-down' : /champions league|promotion|world cup|libertadores|play.?offs?: ?promotion|1\/8/i.test(s) ? 'z-up' : /europa|conference|qualification|sudamericana/i.test(s) ? 'z-eu' : ''; };
    const used = new Set();
    out.innerHTML = d.groups.map((g) => `<div class="card" style="padding:0;overflow:hidden;margin-bottom:14px"><div class="league-h">${crest(d.league && d.league.logo)}<span>${esc((d.league && d.league.country) || '')} · ${esc((d.league && d.league.name) || '')}${g[0] && g[0].group && d.groups.length > 1 ? ' · ' + esc(g[0].group) : ''}</span><small>${esc(t('season', { y: d.season }))}</small></div>
      <div style="overflow-x:auto"><table class="tbl"><thead><tr><th>#</th><th>${esc(t('team'))}</th><th>${t('c_p')}</th><th>${t('c_w')}</th><th>${t('c_d')}</th><th>${t('c_l')}</th><th>${t('c_gd')}</th><th>${t('c_pts')}</th><th class="col-opt">${t('c_form')}</th></tr></thead><tbody>
      ${g.map((r) => { const z = zone(r.description); if (z) used.add(z); return `<tr><td class="${z}">${esc(r.rank)}</td><td><span class="tm">${crest(r.logo)}<b>${esc(r.team)}</b></span></td><td>${esc(r.played)}</td><td>${esc(r.win)}</td><td>${esc(r.draw)}</td><td>${esc(r.lose)}</td><td>${r.gd > 0 ? '+' : ''}${esc(r.gd)}</td><td class="pts">${esc(r.points)}</td><td class="col-opt"><span class="formdots">${String(r.form || '').slice(-5).split('').map((c) => `<span class="fd ${c}">${esc(c)}</span>`).join('')}</span></td></tr>`; }).join('')}
      </tbody></table></div></div>`).join('') +
      (used.size ? `<div class="row muted" style="font-size:13px;margin-bottom:10px">${used.has('z-up') ? `<span class="row" style="gap:6px"><i class="dot win"></i>${esc(t('z_up'))}</span>` : ''}${used.has('z-eu') ? `<span class="row" style="gap:6px"><i class="dot" style="background:var(--blue)"></i>${esc(t('z_eu'))}</span>` : ''}${used.has('z-down') ? `<span class="row" style="gap:6px"><i class="dot loss"></i>${esc(t('z_down'))}</span>` : ''}</div>` : '');
  } catch (e) { if (S.tableId === id) out.innerHTML = `<div class="banner err" role="alert"><div><b>${esc(e.message)}</b><div style="margin-top:8px"><button class="btn sm" data-league="${id}">${ico('refresh', 'sm')} ${esc(t('retry'))}</button></div></div></div>`; }
}
let leagueTimer;
function leagueSearch(v) {
  clearTimeout(leagueTimer);
  if (v.trim().length < 3) { S.leagueHits = []; $('#leagueResults').innerHTML = v.trim() ? `<span class="muted" style="font-size:13px">${esc(t('search_hint'))}</span>` : ''; return; }
  leagueTimer = setTimeout(async () => {
    try { const d = await api('football/leagues?search=' + encodeURIComponent(v.trim())); S.leagueHits = d.leagues || []; $('#leagueResults').innerHTML = S.leagueHits.length ? S.leagueHits.map((l) => `<button class="chip" data-league="${l.id}">${crest(l.logo)}${esc(l.name)} · ${esc(l.country || '')}</button>`).join('') : `<span class="muted" style="font-size:13px">${esc(t('no_results'))}</span>`; }
    catch (e) { $('#leagueResults').innerHTML = `<span class="muted" style="font-size:13px">${esc(e.message)}</span>`; }
  }, 450);
}

/* ================= PREMIUM ================= */
const PLAN_LABEL = { monthly: 'one_month', quarterly: 'three_months', yearly: 'twelve_months' };
async function viewPremium() {
  const c = S.cfg, u = S.me, plans = c.plans || {};
  const base = plans.monthly ? plans.monthly.price / plans.monthly.days * 30 : 0;
  const planBtns = Object.entries(plans).map(([k, p]) => {
    const perMonth = Math.round(p.price / p.days * 30), save = base && k !== 'monthly' ? Math.round((1 - perMonth / base) * 100) : 0;
    return `<button class="plan" data-plan="${k}" aria-pressed="${S.plan === k}"><span class="radio"></span><span><b style="font-size:17px">${esc(t(PLAN_LABEL[k] || k))}</b><small>${esc(t('per_month', { p: money(perMonth) }))}${save > 0 ? ` · <b style="color:var(--pitch-text)">${esc(t('save', { n: save }))}</b>` : ''}</small></span><span class="p">${esc(money(p.price))}</span></button>`;
  }).join('');
  const plan = plans[S.plan]; const num = (c.payNumbers || {})[S.method] || '';
  const mname = S.method === 'wave' ? 'Wave' : 'Orange Money';
  let top = '';
  if (u && u.status === 'premium') top = `<div class="banner ok"><div><b>${esc(t('premium_active', { d: fmt(u.premiumUntil, { day: 'numeric', month: 'long', year: 'numeric' }) }))}</b></div></div>`;
  const form = !u ? `<div class="banner info"><div>${esc(t('need_account'))}<div style="margin-top:10px"><button class="btn primary sm" data-act="auth-up">${esc(t('join'))}</button> <button class="btn sm" data-act="auth-in">${esc(t('signin'))}</button></div></div></div>`
    : `<form id="payForm" novalidate><div class="field"><label for="tx">${esc(t('tx_id'))}</label><input id="tx" autocomplete="off" autocapitalize="characters" placeholder="${esc(t('tx_ph'))}"></div>
       <div class="field"><label for="payer">${esc(t('payer'))}</label><input id="payer" inputmode="tel" value="${esc(u.phone)}"></div><div id="payMsg"></div>
       <button class="btn primary block" id="paySubmit" type="submit">${esc(t('submit_pay'))}</button></form>`;
  $('#premiumOut').innerHTML = `${top}<div class="cols"><div>
    <div class="plans" role="group" aria-label="Plan">${planBtns}</div>
    <div class="card" style="margin-top:14px"><h3>${esc(t('method'))}</h3>
      <div class="method"><button class="wave" data-method="wave" aria-pressed="${S.method === 'wave'}"><i class="sw"></i>Wave</button><button class="orange" data-method="orange" aria-pressed="${S.method === 'orange'}"><i class="sw"></i>Orange Money</button></div>
      <div class="paybox"><div class="muted" style="font-size:13px">${esc(t('amount'))}</div><div class="row" style="justify-content:space-between"><span class="big">${esc(plan ? money(plan.price) : '')}</span><button class="btn sm" data-copy="${plan ? plan.price : ''}">${ico('copy', 'sm')} ${esc(t('copy'))}</button></div>
        <div class="muted" style="font-size:13px;margin-top:10px">${esc(mname)}</div><div class="row" style="justify-content:space-between"><span class="big">${esc(num)}</span><button class="btn sm" data-copy="${esc(num)}">${ico('copy', 'sm')} ${esc(t('copy'))}</button></div></div>
      <ol class="steps"><li><span>${esc(t('pay_step1', { a: plan ? money(plan.price) : '', m: mname }))} <b>${esc(num)}</b></span></li><li><span>${esc(t('pay_step2'))}</span></li><li><span>${esc(t('pay_step3'))}</span></li></ol>
      <div style="margin-top:6px">${form}</div>
      <p class="muted" style="font-size:13px;margin-top:12px">${esc(t('pay_note'))}</p></div>
    </div><div><div class="card"><h3>${esc(t('perks_t'))}</h3><ul class="perks"><li>${ico('check', 'sm')}<span>${esc(t('perk1'))}</span></li><li>${ico('check', 'sm')}<span>${esc(t('perk2'))}</span></li><li>${ico('check', 'sm')}<span>${esc(t('perk3'))}</span></li></ul></div><div id="myPay"></div></div></div>`;
  if (u) loadMyPay();
}
async function loadMyPay() {
  try { S.myReqs = (await api('my-requests')).requests || []; } catch { return; }
  const box = $('#myPay'); if (!box) return;
  let h = '';
  if (S.lastReq) { const wa = `https://wa.me/${S.cfg.whatsapp}?text=` + encodeURIComponent(t('wa_msg', { n: S.me.name, p: S.me.phone, pl: t(PLAN_LABEL[S.lastReq.plan]), a: money(S.lastReq.amount), m: S.lastReq.method === 'wave' ? 'Wave' : 'Orange Money', tx: S.lastReq.txRef }));
    h += `<div class="card" style="border-color:var(--pitch)"><div class="banner ok" style="margin:0 0 12px"><div><b>${esc(t('sent'))}</b></div></div><a class="btn primary block" target="_blank" rel="noopener" href="${esc(wa)}">${ico('wa')} ${esc(t('open_wa'))}</a></div>`; }
  if (S.myReqs.length) h += `<div class="card"><h3>${esc(t('my_pay'))}</h3>${S.myReqs.map((r) => `<div class="reqrow"><span>${esc(fmt(r.created, { day: 'numeric', month: 'short' }))} · ${esc(t(PLAN_LABEL[r.plan] || r.plan))} · <span class="muted">${esc(r.txRef)}</span></span><span class="tag ${r.status === 'approved' ? 'win' : r.status === 'rejected' ? 'loss' : 'gold'}">${esc(r.status === 'approved' ? t('approved') : r.status === 'rejected' ? t('rejected') : t('pending'))}</span></div>`).join('')}<div style="margin-top:12px"><button class="btn sm" data-act="check-status">${ico('refresh', 'sm')} ${esc(t('check_status'))}</button></div></div>`;
  box.innerHTML = h;
}

/* ================= ACCOUNT ================= */
function viewAccount() {
  const u = S.me;
  if (!u) { $('#accountOut').innerHTML = `<div class="card" style="max-width:560px"><h3>${esc(t('st_trial'))}</h3><p class="muted" style="margin-bottom:14px">${esc(t('welcome', { d: S.cfg.trialDays || 3 }))}</p><div class="row"><button class="btn primary" data-act="auth-up">${esc(t('join'))}</button><button class="btn" data-act="auth-in">${esc(t('signin'))}</button></div></div>`; return; }
  const trialEnd = u.status === 'trial' ? `<p class="muted">${esc(t('trial_ends', { d: fmt(u.trialEnds, { day: 'numeric', month: 'long' }) }))}</p>` : '';
  $('#accountOut').innerHTML = `<div class="card" style="max-width:560px"><div class="who"><span class="avatar">${esc(initials(u.name))}</span><div><h3 style="margin:0">${esc(u.name)}</h3><div class="muted">${esc(u.phone)}</div></div></div>
    <div class="banner ${u.status === 'expired' ? 'err' : 'ok'}" style="margin:16px 0 8px"><div><b>${esc(t('st_' + u.status))}</b> · ${esc(statusText(u))}</div></div>${trialEnd}
    <div class="row" style="margin-top:12px">${u.status === 'premium' ? '' : `<button class="btn gold" data-act="go-premium">${ico('crown', 'sm')} ${esc(t('nav_premium'))}</button>`}<button class="btn" data-act="logout">${esc(t('signout'))}</button></div></div>`;
}

/* ---------- auth dialog ---------- */
let authMode = 'in';
function paintAuthTexts() {
  const up = authMode === 'up';
  $('#authTitle').textContent = up ? t('join') : t('signin');
  $('#authSubmit').textContent = up ? t('join') : t('signin');
  $('#authTabIn').setAttribute('aria-pressed', String(!up)); $('#authTabUp').setAttribute('aria-pressed', String(up));
  $('#nameField').hidden = !up; $('#aPass').autocomplete = up ? 'new-password' : 'current-password';
}
function openAuth(mode) { authMode = mode; paintAuthTexts(); $('#authMsg').innerHTML = ''; const d = $('#authDlg'); if (!d.open) d.showModal(); setTimeout(() => (up() ? $('#aName') : $('#aPhone')).focus(), 50); function up() { return authMode === 'up'; } }
async function submitAuth(ev) {
  ev.preventDefault();
  const up = authMode === 'up', phone = $('#aPhone').value, pw = $('#aPass').value, name = $('#aName').value.trim();
  const msg = (m) => { $('#authMsg').innerHTML = `<div class="banner err" role="alert" style="margin:0 0 12px">${esc(m)}</div>`; };
  if (phone.replace(/\D/g, '').length < 8 || pw.length < 6 || (up && !name)) return msg(t('e_signup'));
  const btn = $('#authSubmit'); btn.disabled = true;
  try {
    const r = await api(up ? 'signup' : 'login', up ? { name, phone, password: pw } : { phone, password: pw });
    S.me = r.user; $('#authDlg').close(); $('#aPass').value = ''; toast(t('signed_in'));
    await refreshCore(); if (S.afterAuth) { const f = S.afterAuth; S.afterAuth = null; f(); }
  } catch (e) { msg(errText(e)); } finally { btn.disabled = false; }
}
async function logout() { try { await api('logout', {}); } catch {} S.me = null; S.admin = false; S.tips = S.tips.map((p) => p); await refreshCore(); toast(t('signed_out')); renderView(); }

/* ================= ADMIN ================= */
async function viewAdmin() {
  const out = $('#adminOut');
  if (!S.admin) { out.innerHTML = `<form class="card" id="adminForm" style="max-width:420px"><h3>${esc(t('a_signin'))}</h3><div class="field"><label for="adPw">${esc(t('a_pw'))}</label><input id="adPw" type="password" autocomplete="current-password"></div><div id="adMsg"></div><button class="btn primary block" type="submit">${esc(t('a_signin'))}</button></form>`; return; }
  out.innerHTML = '<div class="sk" style="height:200px;border-radius:12px"></div>';
  try {
    const [rq, us, pr, fs] = await Promise.all([api('admin/requests'), api('admin/users'), api('predictions'), api('admin/football-status')]);
    S.adminData = { requests: rq.requests, users: us.users, tips: pr.predictions, fs };
  } catch (e) { out.innerHTML = `<div class="banner err">${esc(e.message)}</div>`; return; }
  paintAdmin();
}
function paintAdmin() {
  const D = S.adminData, out = $('#adminOut'), tab = S.adminTab;
  const nav = [['pay', 'a_pay'], ['tips', 'a_tips'], ['members', 'a_members'], ['tools', 'a_tools']].map(([k, l]) => `<button class="chip" data-atab="${k}" aria-pressed="${tab === k}">${esc(t(l))}${k === 'pay' && D.requests.some((r) => r.status === 'pending') ? ' •' : ''}</button>`).join('');
  let body = '';
  if (tab === 'pay') {
    const pend = D.requests.filter((r) => r.status === 'pending'), rest = D.requests.filter((r) => r.status !== 'pending');
    const card = (r, actions) => `<div class="arow"><div class="row"><b>${esc(r.name)}</b><span class="tag gold">${esc(t(PLAN_LABEL[r.plan] || r.plan))}</span></div><div class="kv" style="margin:6px 0"><span>${esc(r.phone)}</span><span><b>${esc(money(r.amount))}</b></span><span>${esc(r.method === 'wave' ? 'Wave' : 'Orange Money')}</span><span>ID <b>${esc(r.txRef)}</b></span>${r.payerPhone ? `<span>${esc(r.payerPhone)}</span>` : ''}<span>${esc(fmt(r.created, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span></div>${actions}</div>`;
    body = `<div class="banner info">${esc(t('a_check_money'))}</div><div class="sec">${esc(t('a_pending'))} (${pend.length})</div>` +
      (pend.map((r) => card(r, `<div class="row"><button class="btn primary sm" data-act="approve" data-id="${esc(r.id)}" data-confirm="1">${esc(t('a_approve'))}</button><button class="btn danger sm" data-act="reject" data-id="${esc(r.id)}" data-confirm="1">${esc(t('a_reject'))}</button></div>`)).join('') || `<p class="muted">${esc(t('a_none'))}</p>`) +
      `<div class="sec">${esc(t('a_history'))}</div>` + (rest.slice(0, 40).map((r) => card(r, `<span class="tag ${r.status === 'approved' ? 'win' : 'loss'}">${esc(r.status === 'approved' ? t('approved') : t('rejected'))}</span>`)).join('') || `<p class="muted">${esc(t('a_none'))}</p>`);
  } else if (tab === 'tips') {
    const fxOpts = S.adminFx.map((f, i) => `<option value="${i}" ${S.adminFxSel === i ? 'selected' : ''}>${esc(f.league.name)} · ${esc(f.home.name)} vs ${esc(f.away.name)} (${esc(fmt(f.kickoff, { hour: '2-digit', minute: '2-digit', hour12: false }))})</option>`).join('');
    body = `<div class="card"><h3>${esc(t('a_publish'))}</h3><p class="muted" style="font-size:14px">${esc(t('a_auto'))}</p>
      ${S.cfg.footballEnabled ? `<div class="row" style="align-items:flex-end"><div class="field" style="flex:1;min-width:150px;margin:10px 0"><label for="fxDate">${esc(t('a_date'))}</label><input id="fxDate" type="date" value="${dayStr()}"></div><button class="btn" data-act="load-fx" style="margin-bottom:10px">${esc(t('a_load'))}</button></div>
      <div class="field"><label for="fxSel">${esc(t('a_fixture'))}</label><select id="fxSel"><option value="">—</option>${fxOpts}</select></div>` : ''}
      <div class="grid2"><div class="field"><label for="pLeague">${esc(t('a_league'))}</label><input id="pLeague"></div><div class="field"><label for="pMatch">${esc(t('a_match'))}</label><input id="pMatch" placeholder="Team A vs Team B"></div></div>
      <div class="field"><label for="pMarket">${esc(t('a_market'))}</label><select id="pMarket"><option value="custom">${esc(t('a_custom'))}</option>${(S.cfg.markets || []).map((m) => `<option value="${m}">${esc(t('m_' + m))}</option>`).join('')}</select></div>
      <div class="field" id="pickBox"><label for="pPick">${esc(t('a_pick'))}</label><input id="pPick"></div>
      <div class="grid2"><div class="field"><label for="pOdds">${esc(t('a_odds'))}</label><input id="pOdds" inputmode="decimal"></div><div class="field"><label for="pConf">${esc(t('a_conf'))}</label><input id="pConf" inputmode="numeric" value="70"></div></div>
      <div class="grid2"><div class="field"><label for="pKick">${esc(t('a_kick'))}</label><input id="pKick" type="datetime-local"></div><div class="field"><label for="pTier">${esc(t('a_tier'))}</label><select id="pTier"><option value="premium">${esc(t('premium_tag'))}</option><option value="free">${esc(t('free'))}</option></select></div></div>
      <div class="field"><label for="pNote">${esc(t('a_note'))}</label><textarea id="pNote" rows="2"></textarea></div><div id="pubMsg"></div>
      <button class="btn primary block" data-act="publish">${esc(t('a_publish_btn'))}</button></div>
      <div class="sec">${esc(t('a_manage'))}</div>` +
      (D.tips.map((p) => `<div class="arow"><b>${esc(p.match)}</b> <span class="muted">· ${esc(p.pick || '')} · ${esc(t(p.tier === 'premium' ? 'premium_tag' : 'free'))}${p.finalScore ? ' · ' + esc(p.finalScore) : ''}${p.auto ? ' · auto' : ''}</span><div class="row" style="margin-top:8px"><span class="muted" style="font-size:13px">${esc(t('a_result'))}</span>${['win', 'loss', 'void', 'pending'].map((x) => `<button class="btn sm ${p.result === x ? 'primary' : ''}" data-act="settle" data-id="${esc(p.id)}" data-res="${x}">${esc(resText(x))}</button>`).join('')}<button class="btn sm danger" data-act="del-tip" data-id="${esc(p.id)}" data-confirm="1">${esc(t('a_delete'))}</button></div></div>`).join('') || `<p class="muted">${esc(t('a_none'))}</p>`);
  } else if (tab === 'members') {
    body = `<div class="card"><h3>${esc(t('a_grant'))}</h3><div class="grid2"><div class="field"><label for="gPhone">${esc(t('phone'))}</label><input id="gPhone" inputmode="tel"></div><div class="field"><label for="gDays">${esc(t('a_days'))}</label><input id="gDays" inputmode="numeric" value="30"></div></div><button class="btn" data-act="grant">${esc(t('a_grant_btn'))}</button><div id="grantMsg"></div></div>
      <div class="sec">${esc(t('a_members'))} (${D.users.length})</div><div class="tablewrap"><table><tbody>${D.users.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.phone)}</td><td><span class="tag ${u.status === 'premium' ? 'gold' : ''}">${esc(t('st_' + u.status))}</span></td></tr>`).join('')}</tbody></table></div>`;
  } else {
    const fs = D.fs;
    body = `<div class="card"><h3>football-data.org</h3>${fs.configured ? `<p>${esc(t('a_api_left'))}: <b>${fs.remaining == null ? '?' : fs.remaining}${fs.limit ? ' / ' + fs.limit : ''}</b></p>${fs.lastError ? `<div class="banner err" style="margin-top:10px">${esc(fs.lastError)}</div>` : ''}<div class="row" style="margin-top:12px"><button class="btn" data-act="check-results">${ico('refresh', 'sm')} ${esc(t('a_check_now'))}</button></div><div id="toolMsg"></div>` : `<div class="banner err">${esc(t('football_off_admin'))}</div>`}</div>
      <div style="margin-top:14px"><button class="btn" data-act="admin-logout">${esc(t('a_logout'))}</button></div>`;
  }
  out.innerHTML = `<div class="atabs">${nav}</div>${body}`;
}
function applyFixtureToForm(i) {
  const f = S.adminFx[i]; S.adminFxSel = i === '' ? null : Number(i); if (!f) return;
  $('#pMatch').value = `${f.home.name} vs ${f.away.name}`; $('#pLeague').value = f.league.name;
  $('#pKick').value = new Date(f.kickoff).toISOString().slice(0, 16); // Dakar is UTC+0
}
async function adminAction(act, el) {
  const id = el.dataset.id;
  const run = async (fn, msgId, okMsg) => { try { await fn(); if (okMsg) toast(okMsg); } catch (e) { const m = $(msgId); if (m) m.innerHTML = `<div class="banner err" style="margin:10px 0 0">${esc(errText(e))}</div>`; else toast(e.message); } };
  if (act === 'approve') return run(async () => { await api('admin/approve', { id }); await viewAdmin(); await refreshCore(); }, null, t('a_done'));
  if (act === 'reject') return run(async () => { await api('admin/reject', { id }); await viewAdmin(); }, null, t('a_done'));
  if (act === 'settle') return run(async () => { await api('admin/settle', { id, result: el.dataset.res }); await viewAdmin(); await refreshCore(); });
  if (act === 'del-tip') return run(async () => { await api('admin/delete-prediction', { id }); await viewAdmin(); await refreshCore(); });
  if (act === 'load-fx') return run(async () => { const r = await api('football/fixtures?date=' + $('#fxDate').value); S.adminFx = r.fixtures.filter((f) => f.status === 'NS' || f.status === 'TBD').sort((a, b) => a.kickoff - b.kickoff); S.adminFxSel = null; paintAdmin(); }, '#pubMsg');
  if (act === 'publish') return run(async () => {
    const f = S.adminFx[S.adminFxSel];
    await api('admin/prediction', { sport: 'Football', league: $('#pLeague').value, match: $('#pMatch').value, market: $('#pMarket').value, pick: $('#pPick') ? $('#pPick').value : '', odds: $('#pOdds').value, confidence: $('#pConf').value, kickoff: $('#pKick').value, kickoffMs: f ? f.kickoff : undefined, note: $('#pNote').value, tier: $('#pTier').value, fixtureId: f ? f.id : undefined, homeName: f ? f.home.name : undefined, awayName: f ? f.away.name : undefined });
    S.adminFxSel = null; await viewAdmin(); await refreshCore();
  }, '#pubMsg', t('a_published'));
  if (act === 'grant') return run(async () => { await api('admin/grant', { phone: $('#gPhone').value, days: $('#gDays').value }); $('#grantMsg').innerHTML = `<div class="banner ok" style="margin:10px 0 0">${esc(t('a_done'))}</div>`; await viewAdmin(); }, '#grantMsg');
  if (act === 'check-results') return run(async () => { const r = await api('admin/check-results', {}); $('#toolMsg').innerHTML = `<div class="banner ${r.error ? 'err' : 'ok'}" style="margin:10px 0 0">${esc(r.error || r.settled + ' / ' + r.checked)}</div>`; if (r.settled) { await refreshCore(); } }, '#toolMsg');
  if (act === 'admin-logout') return run(async () => { await api('admin/logout', {}); S.admin = false; viewAdmin(); });
}

/* ================= events ================= */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('button,a[data-act],[data-fx]'); if (!el) return;
  const d = el.dataset;
  if (d.confirm && !el.classList.contains('armed')) { el.classList.add('armed'); el.dataset.label = el.textContent; el.textContent = t('a_confirm'); setTimeout(() => { el.classList.remove('armed'); if (el.dataset.label) el.textContent = el.dataset.label; }, 3500); return; }
  if (d.view) return go(d.view);
  if (d.day) { if (d.day === 'live') S.live = true; else { S.live = false; S.day = d.day; } S.groupLimit = 30; renderDays(); return loadFixtures(); }
  if (d.filter) { S.filter = d.filter; S.groupLimit = 30; $$('#fxFilters [data-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === S.filter))); return paintFixtures(); }
  if (d.fx) return openAnalysis(Number(d.fx));
  if (d.tf) { S.tipFilter = d.tf; return viewTips(); }
  if (d.league) return loadTable(Number(d.league));
  if (d.plan) { S.plan = d.plan; return viewPremium(); }
  if (d.method) { S.method = d.method; return viewPremium(); }
  if (d.copy) return copyText(d.copy);
  if (d.atab) { S.adminTab = d.atab; return paintAdmin(); }
  const act = d.act;
  if (act === 'reload-fx') return loadFixtures();
  if (act === 'more-groups') { S.groupLimit += 30; return paintFixtures(); }
  if (act === 'retry-analysis') return loadAnalysis(Number(d.id));
  if (act === 'go-premium') { $('#sheet').open && $('#sheet').close(); return go('premium'); }
  if (act === 'go-tips') return go('tips');
  if (act === 'auth-up') { $('#sheet').open && $('#sheet').close(); return openAuth('up'); }
  if (act === 'auth-in') return openAuth('in');
  if (act === 'unlock') { $('#sheet').open && $('#sheet').close(); if (!S.me) { S.afterAuth = () => go('premium'); return openAuth('up'); } return go('premium'); }
  if (act === 'logout') return logout();
  if (act === 'check-status') { const before = S.me && S.me.status; await refreshCore(); await loadMyPay(); if (S.me && S.me.status === 'premium' && before !== 'premium') toast(t('premium_active', { d: fmt(S.me.premiumUntil, { day: 'numeric', month: 'long' }) })); return; }
  if (['approve', 'reject', 'settle', 'del-tip', 'load-fx', 'publish', 'grant', 'check-results', 'admin-logout'].includes(act)) return adminAction(act, el);
});
document.addEventListener('submit', async (e) => {
  if (e.target.id === 'authForm') return submitAuth(e);
  if (e.target.id === 'payForm') {
    e.preventDefault(); const btn = $('#paySubmit'); btn.disabled = true;
    try { const r = await api('upgrade', { plan: S.plan, method: S.method, txRef: $('#tx').value, payerPhone: $('#payer').value }); S.lastReq = r.request; await loadMyPay(); toast(t('sent')); $('#myPay').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    catch (err) { $('#payMsg').innerHTML = `<div class="banner err" role="alert">${esc(errText(err))}</div>`; } finally { btn.disabled = false; }
  }
  if (e.target.id === 'adminForm') { e.preventDefault(); try { await api('admin/login', { password: $('#adPw').value }); S.admin = true; viewAdmin(); } catch (err) { $('#adMsg').innerHTML = `<div class="banner err" role="alert">${esc(errText(err))}</div>`; } }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'fxSel') applyFixtureToForm(e.target.value);
  if (e.target.id === 'pMarket') $('#pickBox').hidden = e.target.value !== 'custom';
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'fxSearch') { S.q = e.target.value; S.groupLimit = 30; paintFixtures(); }
  if (e.target.id === 'leagueSearch') leagueSearch(e.target.value);
});
document.addEventListener('error', (e) => { if (e.target && e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true); // hide broken crests quietly
$('#themeBtn').addEventListener('click', () => setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark'));
$('#lang-en').addEventListener('click', () => setLang('en')); $('#lang-fr').addEventListener('click', () => setLang('fr'));
$('#acctBtn').addEventListener('click', () => (S.me ? go('account') : openAuth('in')));
$('#authTabIn').addEventListener('click', () => { authMode = 'in'; paintAuthTexts(); }); $('#authTabUp').addEventListener('click', () => { authMode = 'up'; paintAuthTexts(); });
$('#authClose').addEventListener('click', () => $('#authDlg').close());
$('#sheetClose').addEventListener('click', () => $('#sheet').close());
['#sheet', '#authDlg'].forEach((s) => $(s).addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); })); // click on the backdrop closes
$('#shareBtn').addEventListener('click', async () => {
  const data = { title: 'MatchPulse', text: 'MatchPulse: live football scores, fixtures and tips.', url: location.origin };
  try { if (navigator.share) { await navigator.share(data); return; } await navigator.clipboard.writeText(data.url); toast(t('link_copied')); }
  catch (err) { if (err && err.name !== 'AbortError') toast(data.url); }
});
window.addEventListener('hashchange', route);

/* ad slot: loaded only when the visitor scrolls near it (unchanged provider and unit) */
(function () {
  const slot = $('#adsterra-bottom'); if (!slot) return; let loaded = false;
  const home = slot.parentNode, nextSib = slot.nextSibling, host = $('#adHost'), mq = matchMedia('(min-width:1000px)');
  const place = () => { if (mq.matches && host) host.appendChild(slot); else if (slot.parentNode !== home) home.insertBefore(slot, nextSib); }; // same single ad unit: sidebar on desktop, page bottom on phones
  place(); (mq.addEventListener ? mq.addEventListener('change', place) : mq.addListener(place));
  const load = () => { if (loaded) return; loaded = true; const s = document.createElement('script'); s.async = true; s.setAttribute('data-cfasync', 'false'); s.src = 'https://bauval.org/21/b2ab14d48be63520f07bd397128e14da'; document.body.appendChild(s); };
  if ('IntersectionObserver' in window) { const o = new IntersectionObserver((en) => { if (en.some((x) => x.isIntersecting)) { load(); o.disconnect(); } }, { rootMargin: '350px 0px' }); o.observe(slot); }
  else window.addEventListener('scroll', () => { if (slot.getBoundingClientRect().top < innerHeight + 350) load(); }, { passive: true, once: true });
})();

/* second Adsterra unit (script-only format): loaded once, after the visitor's first tap or scroll, never blocking the first screen */
(function () {
  let done = false;
  const go = () => {
    if (done) return; done = true;
    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((e) => window.removeEventListener(e, go));
    const s = document.createElement('script'); s.async = true; s.setAttribute('data-cfasync', 'false'); s.src = 'https://bauval.org/14/b943b7e08607507e487627496533e506'; document.body.appendChild(s);
  };
  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((e) => window.addEventListener(e, go, { passive: true }));
})();

/* ---------------- boot ---------------- */
(async function boot() {
  const saved = store.get('mp-theme'); if (saved === 'dark' || saved === 'light') document.documentElement.setAttribute('data-theme', saved);
  paintThemeBtn(); applyStatic();
  try { S.cfg = await api('config'); } catch (e) { const w = $('#wake'); w.className = 'banner err'; w.textContent = e.message; w.hidden = false; }
  route();
  refreshCore();
})();
