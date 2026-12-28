"""Fabrique le raccourci iPhone « Coach muscu » : il lit Santé et envoie les mesures par e-mail.

python3 fabrique.py sortie.plist         -> envoi par l'app Mail, sans rien toucher ;
python3 fabrique.py sortie.plist gmail   -> l'app Gmail s'ouvre avec l'e-mail prêt, il reste à toucher la flèche d'envoi.
Le fichier sort en clair : il faut le faire signer avant de l'ouvrir sur un iPhone.
L'adresse n'est pas dans le fichier : l'iPhone la demande au moment de l'ajout.
"""
import plistlib, sys, uuid

NS = uuid.UUID('6f1c3a52-0f6b-4a0e-9d55-3f3c1b7f6a10')
uid = lambda n: str(uuid.uuid5(NS, n)).upper()
OBJ = '\ufffc'  # la place d'une variable dans un texte
FMT = {'Type': 'WFDateFormatVariableAggrandizement', 'WFDateFormatStyle': 'Custom', 'WFDateFormat': 'yyyy-MM-dd HH:mm', 'WFTimeFormatStyle': 'None', 'WFISO8601IncludeTime': False}


def out(name, label, *agg):
    ref = {'Type': 'ActionOutput', 'OutputUUID': uid(name), 'OutputName': label}
    return {**ref, 'Aggrandizements': list(agg)} if agg else ref


def prop(name, p, date=False):
    return out(name, 'Health Samples', {'Type': 'WFPropertyVariableAggrandizement', 'PropertyName': p}, *([FMT] if date else []))


def text(*parts):
    s, at = '', {}
    for p in parts:
        if isinstance(p, dict):
            at['{%d, 1}' % len(s)] = p
            s += OBJ
        else:
            s += p
    return {'WFSerializationType': 'WFTextTokenString', 'Value': {'string': s, 'attachmentsByRange': at}}


def action(kind, **params):
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + kind, 'WFWorkflowActionParameters': params}


def swap(name, source, old, new):
    return action('text.replace', UUID=uid(name), WFInput=text(out(source, 'Text')), WFReplaceTextFind=old, WFReplaceTextReplace=new, WFReplaceTextRegularExpression=True)


def encode(name, source):
    return action('urlencode', UUID=uid(name), WFEncodeMode='Encode', WFInput=text(source))


def find(name, kind, days, **more):
    rows = [
        {'Property': 'Type', 'Operator': 4, 'Removable': False, 'Bounded': True, 'Values': {'Enumeration': {'Value': kind, 'WFSerializationType': 'WFStringSubstitutableState'}}},
        {'Property': 'Start Date', 'Operator': 1001, 'Removable': True, 'Bounded': True, 'Values': {'Number': days, 'Unit': 16}},  # 1001 : dans les derniers, 16 : jours
    ]
    return action('filter.health.quantity', UUID=uid(name), WFContentItemSortProperty='Start Date', WFContentItemSortOrder='Latest First',
                  WFContentItemFilter={'WFSerializationType': 'WFContentPredicateTableTemplate', 'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': rows}}, **more)


# nom dans l'e-mail, type dans Santé, jours demandés, réglages en plus, ce qu'on envoie
KINDS = [
    ('poids', 'Weight', 4, {}, 'vd'),
    ('gras', 'Body Fat Percentage', 4, {}, 'vd'),
    ('pas', 'Steps', 4, {'WFHKSampleFilteringGroupBy': 'Day'}, 'vds'),
    ('pouls', 'Resting Heart Rate', 4, {}, 'vd'),
    ('sommeil', 'Sleep', 3, {}, 'vdfs'),
]
PART = {'v': ('valeur', 'Value', False), 'd': ('debut', 'Start Date', True), 'f': ('fin', 'End Date', True), 's': ('source', 'Source', False)}


def build(gmail=False):
    body = []
    for name, _, days, _, parts in KINDS:
        body.append('#%s %d\n' % (name, days))
        for p in parts:
            label, key, date = PART[p]
            body += ['@%s\n' % label, prop(name, key, date), '\n']
    body.append('#fin')
    now = {'Type': 'CurrentDate', 'Aggrandizements': [FMT]}
    actions = [action('gettext', UUID=uid('adresse'), WFTextActionText='')]
    actions += [find(n, k, d, **more) for n, k, d, more, _ in KINDS]
    if gmail:
        # l'app Gmail peut perdre les retours à la ligne : un « ; » les remplace. L'adresse perd ses espaces et ses retours à la ligne
        actions += [
            action('gettext', UUID=uid('message'), WFTextActionText=text(*body)),
            swap('ligne', 'message', '\\n', ' ; '), swap('destinataire', 'adresse', '\\s', ''),
            action('gettext', UUID=uid('objet'), WFTextActionText=text('Coach muscu sante ', now)), encode('objet-lien', out('objet', 'Text')), encode('message-lien', out('ligne', 'Updated Text')),
            action('openurl', UUID=uid('envoi'), WFInput=text('googlegmail:///co?to=', out('destinataire', 'Updated Text'), '&subject=', out('objet-lien', 'URL Encoded Text'), '&body=', out('message-lien', 'URL Encoded Text'))),
        ]
    else:
        # ne garde que l'adresse : un retour à la ligne tapé derrière suffit à bloquer l'envoi (« Destinataires non valides »)
        actions.append(action('detect.emailaddress', UUID=uid('destinataire'), WFInput=text(out('adresse', 'Text'))))
        # un seul texte d'abord : le bloc d'envoi, lui, découpe un message qui contient des listes en autant de morceaux
        actions.append(action('gettext', UUID=uid('message'), WFTextActionText=text(*body)))
        actions.append(action('sendemail', UUID=uid('envoi'), WFSendEmailActionToRecipients={'WFSerializationType': 'WFTextTokenAttachment', 'Value': out('destinataire', 'Email Addresses')},
                              WFSendEmailActionSubject=text('Coach muscu sante ', now), WFSendEmailActionInputAttachments=text(out('message', 'Text')), WFSendEmailActionShowComposeSheet=False))
    return {
        'WFWorkflowClientVersion': '4018.0.4', 'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
        'WFWorkflowIcon': {'WFWorkflowIconStartColor': 4282601983, 'WFWorkflowIconGlyphNumber': 59740},
        'WFWorkflowTypes': [], 'WFQuickActionSurfaces': [], 'WFWorkflowInputContentItemClasses': [], 'WFWorkflowOutputContentItemClasses': [],
        'WFWorkflowHasShortcutInputVariables': False, 'WFWorkflowHasOutputFallback': False,
        'WFWorkflowImportQuestions': [{'ActionIndex': 0, 'Category': 'Parameter', 'ParameterKey': 'WFTextActionText', 'DefaultValue': '', 'Text': 'Ton adresse Gmail, celle reliée à Claude'}],
        'WFWorkflowActions': actions,
    }


if __name__ == '__main__':
    with open(sys.argv[1], 'wb') as f:
        plistlib.dump(build(sys.argv[2:] == ['gmail']), f)
