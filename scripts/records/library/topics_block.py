"""Civgraph scope topic patterns (A-H) for the library scope rules (scope_rules.py). Moved from the QUB labelling 28 Nov 2026."""
import re

T = lambda p: re.compile(p, re.I)

TOPIC_SUBJ = {
 "A": T(r"Law and legislation|\bLaw\b|\bLaws\b|\bStatutes\b|Constitutional law|\bConstitution(s|al)?\b|\bTreaties\b|"
        r"Law reports|Legal|\bCourts\b|Judicial|\bJudges\b|\bCriminal law|\bJurisprudence|Delegated legislation|"
        r"Administrative law|Land tenure--Law|Tithes|Penal laws|Anglo-Irish Treaty|Good Friday Agreement|"
        r"Belfast Agreement|Act of Union|Union, Act of|Government of Ireland Act|Statute of Kilkenny|Brehon laws|"
        r"Law, Celtic|Law, Irish|Law--Ireland|Trials\b|Courts-martial|Coroners|Magistrates|Justices of the peace|Proclamations"),
 "B": T(r"Politics and government|Parliament|Legislative bodies|\bLegislat|Oireachtas|D[aá]il|Seanad|Stormont|"
        r"Executive departments|Administrative agencies|Government publications|Public administration|"
        r"Civil service|Royal commissions|Commissions of inquiry|Governmental investigations|"
        r"Lord Lieutenant|Lords lieutenant|Viceroy|Dublin Castle|Chief Secretary|Privy Council|"
        r"Northern Ireland Assembly|Northern Ireland Office|Parliamentary papers"),
 "C": T(r"\bElections?\b|\bVoting\b|\bVoters\b|\bSuffrage\b|Political parties|Legislators|Members of Parliament|"
        r"\bPoliticians\b|Representative government|Election districts|Apportionment|Proportional representation|"
        r"Electoral|Poll books|Referendum|Party affiliation|Prime ministers|Taoisigh|Statesmen|"
        r"Fianna F[aá]il|Fine Gael|Labour Party|Sinn F[eé]in|Ulster Unionist|Democratic Unionist|"
        r"Social Democratic and Labour|Alliance Party|Irish Parliamentary Party|Nationalist Party"),
 "D": T(r"Local government|Municipal government|Municipal|County council|Municipal corporations|"
        r"Grand jur|Poor law|Poor-law|Board of guardians|Workhouses|\bPolice\b|Constabulary|Garda|"
        r"Dioceses|Diocese|\bParishes\b|Parish|Administrative and political divisions|"
        r"Urban district|Rural district|Boroughs|Town councils|Registration districts"),
 "E": T(r"Names, Geographical|Place names|Placenames|Townlands|Baronies|\bMaps\b|Cartograph|Ordnance Survey|"
        r"Ordnance survey memoirs|\bValuation\b|Griffith|Down Survey|Civil Survey|Plantation|"
        r"Land tenure|Land reform|Land use|Landlord|Estates|Land Commission|Land Acts|Encumbered Estates|"
        r"Gazetteers|Atlases|Historical geography|Boundaries|Surveying|Cadastral|Tithe applotment|"
        r"Topography|Cities and towns|Villages|Local history|Human geography"),
 "F": T(r"\bCensus\b|Population|Statistics|Statistical|Vital statistics|Emigration and immigration--Statistics|"
        r"Demography|Agricultural statistics|Electoral registers|Registers of (births|deaths|marriages)"),
 "G": T(r"Home rule|Nationalism|Unionism|Republicanism|Fenian|"
        r"Irish Republican Army|Ulster Volunteer|Irish Volunteers|Partition|Political violence|Troubles|"
        r"Anglo-Irish|Irish question|Constitutional history|Autonomy and independence|"
        r"Irish Republican Brotherhood|United Irishmen|Land League|Political science|Political activity|"
        r"Paramilitary|Loyalis|Orange Order|Civil rights|Hunger strikes|Peace process|"
        r"Sovereignty|Catholic emancipation|Insurgency|Internment|Political prisoners|Clans|Chieftains|Lordship"),
 "H": T(r"Bibliography|Biography--Dictionaries|Biography--Registers|Archives|--Sources|Newspapers|"
        r"Periodicals--Indexes|Registers\b|Library resources|Calendars|Record offices|Public records|Archival resources"),
}

TOPIC_TITLE = {
 "A": T(r"^An act\b|^Anno regni|\bproclamation\b|\btrial of\b|\bact(s)? (for|to|of|relating|concerning)\b|\bstatutes?\b|"
        r"\bstatutory (rules|instruments|orders)\b|\bOrders? in Council\b|\bIrish Reports\b|\bLaw Reports\b|\blaw of\b|"
        r"\blaws of\b|\bconstitution\b|\bBunreacht\b|\btreaty\b|\bjudgments?\b|\bcases\b.*\bcourts?\b|\bjurisprudence\b|"
        r"\bbill\b.*\b(Ireland|Irish)\b|\bAgreement\b.*\b(Belfast|Good Friday|Anglo-Irish|Sunningdale)\b|"
        r"\bRepresentation of the People\b|\bBallot Act\b|\bLocal Government \(Ireland\)|\bstatute book\b|"
        r"\bpublic general acts\b|\bacts of the Oireachtas\b"),
 "B": T(r"\bparliament(ary)?\b|\bdebates\b|\bhansard\b|\bjournals? of the house\b|\bhouse of commons\b|\bhouse of lords\b|"
        r"\bD[aá]il\b|\bSeanad\b|\bOireachtas\b|\bStormont\b|\broyal commission\b|\bselect committee\b|"
        r"\bcommission(ers)? of inquiry\b|\bconsultati(ve|on) (document|paper)\b|\bcommand paper\b|\bminist(ry|er) of\b|"
        r"\bLocal Government Board\b|\bRegistrar[- ]General\b|\bgovernment of Ireland\b|\blord lieutenant\b"),
 "C": T(r"\belections?\b|\belectoral\b|\belectors\b|\bvoters?\b|\bpoll(ing)? books?\b|\bfranchise\b|\bconstituenc|"
        r"\bboundary commission\b|\bMPs\b|\bTDs\b|\bMLAs\b|\bmembers of parliament\b|\bDod's\b|\bThom's\b|"
        r"\bsenators\b|\bcouncillors\b|\bpoliticians\b|\btaoiseach\b|\bt[aá]naiste\b|\bprime minister\b|\bstatesman\b"),
 "D": T(r"\bcounty council\b|\bcorporation of\b|\bgrand jur|\bboards? of guardians\b|\bpoor law\b|\bunion workhouse\b|"
        r"\burban (district|council)\b|\brural district\b|\bmunicipal\b|\bborough\b|\bconstabulary\b|"
        r"\bpolice\b|\bdiocese\b|\blocal authorit|\bparish(es)?\b|\blocal government\b|\btown commissioners\b|\bpetty sessions\b"),
 "E": T(r"\btownlands?\b|\bbarony\b|\bbaronies\b|\bplace[- ]?names?\b|\bordnance survey\b|\bmemoirs?\b.*\bparish|"
        r"\bvaluation\b|\bGriffith\b|\bDown Survey\b|\bCivil Survey\b|\bplantation\b|\bestates?\b|\bland (act|commission|"
        r"question|war|league|tenure|purchase)\b|\bgazetteer\b|\batlas\b|\bmap(s)? of\b|\btopograph|\bsurvey of\b|"
        r"\bhistory of the (county|city|town|parish|barony) of\b|\bcounty of\b|\blandlord"),
 "F": T(r"\bcensus\b|\bpopulation\b|\bstatistic|\bdirectory\b|\bdirectories\b|\balmanac\b|\bregistrar\b|"
        r"\bemigration\b.*\bstatistic|\bagricultural statistics\b"),
 "G": T(r"\bhome rule\b|\brepeal\b|\brebellion\b|\brising\b|\brevolution\b|\bpartition\b|\btroubles\b|"
        r"\bwar of independence\b|\bcivil war\b|\bfenian|\bnationalis|\bunionis|\brepublican|\bloyalis|\bIRA\b|"
        r"\bUVF\b|\bvolunteers\b|\bpeace process\b|\bcivil rights\b|\bpolitics\b|\bpolitical\b|\bconstitutional\b|"
        r"\bsovereignty\b|\bcatholic emancipation\b|\bthe Irish question\b|\bunited irishmen\b|\bthe union\b|\blegislative union\b"),
 "H": T(r"\bbibliograph|\bdictionary of\b.*\bbiography\b|\bbiographical dictionary\b|\bguide to (the )?sources\b|"
        r"\bnewspaper|\bcalendar of\b|\bindex to\b|\bguide to the records\b|\bsources for\b"),
}

HARD_OUT = T(r"--(Fiction|Drama|Poetry|Juvenile fiction|Juvenile literature|Songs and music|Humor|Caricatures and cartoons)\b|^(Fiction|Poetry)\b")
