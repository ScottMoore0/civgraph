/* This work is licensed under a Creative Commons Attribution 4.0 International License - http://creativecommons.org/licenses/by/4.0
 * Created by James Bligh (@anamates) for clairebyrne.ie and all thanks to data.localgov.ie
 */

//some control variables

/** @type {number | undefined} the running count's interval */
var loop;
/** @type {number[]} */
var activeFinalStatusTimers = [];
// The fitted layout's vote text (animateStages option `compact`): the running total and the status,
// without the "+ transfer" column, so it fits beside a phone's bars.
var compactTransferText = false;
var NON_TRANSFERABLE_CANONICAL = 'nontransferable';

// Utility: format number string with commas (e.g. "12345" ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ "12,345")
/** @param {string | number} x */
function numberWithCommas(x) {
    return x.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** @param {unknown} value */
function stripCandidateDagger(value) {
    if (value === null || typeof value === 'undefined') {
        return '';
    }
    return String(value)
        .replace(/[‡]+/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/** @param {Array<string | number> | null | undefined} a @param {Array<string | number> | null | undefined} b */
function _dhondtTupleCompare(a, b) {
    if (!a && !b) {
        return 0;
    }
    if (!a) {
        return -1;
    }
    if (!b) {
        return 1;
    }
    var len = Math.max(a.length, b.length);
    for (var idx = 0; idx < len; idx += 1) {
        var av = idx < a.length ? a[idx] : null;
        var bv = idx < b.length ? b[idx] : null;
        if (av === bv) {
            continue;
        }
        if (typeof av === 'string' && typeof bv === 'string') {
            return av > bv ? 1 : -1;
        }
        return (av || 0) > (bv || 0) ? 1 : -1;
    }
    return 0;
}

/** @param {ForumParty | null | undefined} entry @param {number | null} seatNumber @param {string} existingName */
function _forumCandidateName(entry, seatNumber, existingName) {
    if (!entry) {
        return stripCandidateDagger(existingName || '');
    }
    var list = Array.isArray(entry.listCandidates) ? entry.listCandidates : [];
    if (!list.length) {
        return stripCandidateDagger(existingName || '');
    }
    if (existingName) {
        return existingName;
    }
    if (Number.isFinite(seatNumber) && seatNumber > 0) {
        var match = list.find(function (/** @type {ForumListCandidate | null | undefined} */ item) {
            return parseNumeric(item && item.rank) === seatNumber;
        });
        if (match && match.name) {
            return stripCandidateDagger(match.name);
        }
        var offset = seatNumber - 1;
        if (offset >= 0 && offset < list.length) {
            var fallback = list[offset];
            if (fallback && fallback.name) {
                return stripCandidateDagger(fallback.name);
            }
        }
    }
    var first = list.find(function (/** @type {ForumListCandidate | null | undefined} */ item) { return item && item.name; });
    return first && first.name ? stripCandidateDagger(first.name) : stripCandidateDagger(existingName || '');
}

/** @param {Map<string, ForumParty>} partyMap @param {number} seatTotal @returns {ForumAllocation[]} */
function _computeForumSequenceFallback(partyMap, seatTotal) {
    /** @type {ForumAllocation[]} */
    var result = [];
    if (!(partyMap instanceof Map) || !partyMap.size) {
        return result;
    }
    var rounds = Number.isFinite(seatTotal) && seatTotal > 0 ? seatTotal : partyMap.size;
    /** @type {Record<string, number>} */
    var allocations = {};
    for (var roundIdx = 0; roundIdx < rounds; roundIdx += 1) {
        var best = /** @type {{ entry: ForumParty, token: string, seatsBefore: number, quotient: number, tuple: Array<string | number> } | null} */ (null);
        partyMap.forEach(function (entry, token) {
            if (!entry || !token) {
                return;
            }
            var seatsBefore = allocations[token] || 0;
            var divisor = seatsBefore + 1;
            var quotient = divisor > 0 ? entry.baseVotes / divisor : entry.baseVotes;
            var tuple = [
                Number.isFinite(quotient) ? quotient : 0,
                Number.isFinite(entry.baseVotes) ? entry.baseVotes : 0,
                -seatsBefore,
                (entry.name || '').toLowerCase(),
            ];
            if (!best || _dhondtTupleCompare(tuple, best.tuple) > 0) {
                best = {
                    entry: entry,
                    token: token,
                    seatsBefore: seatsBefore,
                    quotient: quotient,
                    tuple: tuple,
                };
            }
        });
        if (!best || !best.entry) {
            break;
        }
        var seatsAfter = best.seatsBefore + 1;
        allocations[best.token] = seatsAfter;
        result.push({
            round: roundIdx + 1,
            party: best.entry.name || '',
            token: best.token,
            seat_number: seatsAfter,
            candidate_rank: seatsAfter,
            candidate_name: _forumCandidateName(best.entry, seatsAfter, ''),
            quotient: best.quotient,
        });
    }
    return result;
}

/** @param {Map<string, ForumParty>} partyMap @param {unknown} rawSequence @param {number} seatTotal */
function _resolveForumSequence(partyMap, rawSequence, seatTotal) {
    /** @type {ForumAllocation[]} */
    var cleaned = [];
    if (Array.isArray(rawSequence)) {
        rawSequence.forEach(function (/** @type {ForumSequenceItem | null} */ item, /** @type {number} */ idx) {
            if (!item || typeof item !== 'object') {
                return;
            }
            var party = item.party || '';
            var token = normalisePartyKey(party);
            if (!token) {
                return;
            }
            var roundVal = parseNumeric(item.round);
            if (!Number.isFinite(roundVal) || roundVal <= 0) {
                roundVal = idx + 1;
            }
            var seatNumber = parseNumeric(item.seat_number);
            if (!Number.isFinite(seatNumber) || seatNumber <= 0) {
                seatNumber = null;
            }
            var candidateRank = parseNumeric(item.candidate_rank);
            if (!Number.isFinite(candidateRank) || candidateRank <= 0) {
                candidateRank = seatNumber;
            }
            var candidateName = stripCandidateDagger(item.candidate_name || '');
            var quotient = parseNumeric(item.quotient);
            var target = partyMap.get(token) || null;
            if (target) {
                var resolvedSeat = seatNumber || candidateRank || (idx + 1);
                var resolvedRank = candidateRank || resolvedSeat;
                candidateName = _forumCandidateName(target, resolvedRank, candidateName);
                cleaned.push({
                    round: roundVal,
                    party: target.name || party,
                    token: target.token || token,
                    seat_number: resolvedSeat,
                    candidate_rank: resolvedRank,
                    candidate_name: candidateName,
                    quotient: quotient,
                });
            } else {
                cleaned.push({
                    round: roundVal,
                    party: party,
                    token: token,
                    seat_number: seatNumber,
                    candidate_rank: candidateRank,
                    candidate_name: candidateName,
                    quotient: quotient,
                });
            }
        });
    }
    var desiredSeats = Number.isFinite(seatTotal) && seatTotal > 0 ? seatTotal : 0;
    var validCount = cleaned.filter(function (entry) { return entry && entry.token; }).length;
    if (!desiredSeats) {
        desiredSeats = validCount || partyMap.size;
    }
    if (validCount < desiredSeats) {
        cleaned = _computeForumSequenceFallback(partyMap, desiredSeats);
        validCount = cleaned.length;
    }
    var finalSequence = cleaned.map(function (entry, idx) {
        if (!entry || typeof entry !== 'object') {
            return null;
        }
        var token = entry.token || normalisePartyKey(entry.party || '');
        var roundVal = parseNumeric(entry.round);
        if (!Number.isFinite(roundVal) || roundVal <= 0) {
            roundVal = idx + 1;
        }
        var seatNumber = parseNumeric(entry.seat_number);
        if (!Number.isFinite(seatNumber) || seatNumber <= 0) {
            seatNumber = idx + 1;
        }
        var candidateRank = parseNumeric(entry.candidate_rank);
        if (!Number.isFinite(candidateRank) || candidateRank <= 0) {
            candidateRank = seatNumber;
        }
        var target = partyMap.get(token) || null;
        var candidateName = stripCandidateDagger(entry.candidate_name || '');
        if (target) {
            candidateName = _forumCandidateName(target, candidateRank, candidateName);
            return {
                round: roundVal,
                party: target.name || entry.party || '',
                token: target.token || token,
                seat_number: seatNumber,
                candidate_rank: candidateRank,
                candidate_name: candidateName,
                quotient: parseNumeric(entry.quotient),
            };
        }
        return {
            round: roundVal,
            party: entry.party || '',
            token: token,
            seat_number: seatNumber,
            candidate_rank: candidateRank,
            candidate_name: candidateName,
            quotient: parseNumeric(entry.quotient),
        };
    }).filter(function (entry) { return entry !== null; });

    return {
        sequence: finalSequence,
        seatTotal: desiredSeats || finalSequence.length,
    };
}

/** @param {ForumSource | null | undefined} constituency @returns {ForumDataset | null} */
function buildForumAnimationDataset(constituency) {
    if (!constituency || typeof constituency !== 'object') {
        return null;
    }
    var forum = constituency.forum && typeof constituency.forum === 'object' ? constituency.forum : {};
    var rows = Array.isArray(forum.rows) ? forum.rows : [];
    if (!rows.length) {
        return null;
    }
    var sequenceRaw = Array.isArray(forum.sequence) ? forum.sequence : [];
    var totals = forum.totals && typeof forum.totals === 'object' ? forum.totals : {};
    var isRegionalListing = Boolean(totals.is_regional_listing);
    var constituencySeatCap = 5;
    var regionalSeatCap = 20;
    var preferredSeatCap = isRegionalListing ? regionalSeatCap : constituencySeatCap;

    var seatTotalRaw = totals.seat_total !== undefined ? totals.seat_total : null;
    var seatTotal = parseNumeric(seatTotalRaw);
    if (!Number.isFinite(seatTotal) || seatTotal <= 0) {
        seatTotal = sequenceRaw.length || rows.length;
    }
    if (!seatTotal || seatTotal < 1) {
        seatTotal = rows.length || 1;
    }
    if (!Number.isFinite(seatTotal) || seatTotal <= 0) {
        seatTotal = preferredSeatCap;
    }
    if (Number.isFinite(preferredSeatCap) && preferredSeatCap > 0 && Number.isFinite(seatTotal) && seatTotal > preferredSeatCap) {
        seatTotal = preferredSeatCap;
    }
    if (!Number.isFinite(seatTotal) || seatTotal <= 0) {
        seatTotal = preferredSeatCap || 1;
    }
    var validTotal = parseNumeric(totals.valid_total);
    if (!Number.isFinite(validTotal) || validTotal <= 0) {
        validTotal = rows.reduce(function (/** @type {number} */ sum, /** @type {ForumRow | null} */ row) {
            var votes = parseNumeric(row && row.votes);
            return sum + (Number.isFinite(votes) ? votes : 0);
        }, 0);
    }

    /** @type {Map<string, ForumParty>} */
    var partyMap = new Map();
    var maxBase = 0;
    rows.forEach(function (/** @type {ForumRow | null} */ row) {
        if (!row || typeof row !== 'object') {
            return;
        }
        var party = row.party || '';
        var token = normalisePartyKey(party);
        if (!token) {
            token = party.toLowerCase();
        }
        if (partyMap.has(token)) {
            return;
        }
        var votes = parseNumeric(row.votes);
        var voteValue = Number.isFinite(votes) ? votes : 0;
        maxBase = Math.max(maxBase, voteValue);
        var share = parseNumeric(row.vote_share);
        if (!Number.isFinite(share) && Number.isFinite(validTotal) && validTotal > 0) {
            share = (voteValue / validTotal) * 100;
        }
        var listCandidates = Array.isArray(row.list_candidates) ? row.list_candidates.slice() : [];
        partyMap.set(token, {
            name: party,
            token: token,
            baseVotes: voteValue,
            voteShare: Number.isFinite(share) ? share : null,
            colour: row.party_colour || getPartyColour(party),
            listCandidates: listCandidates,
            displayTimeline: [],
            shareTimeline: [],
            seatBeforeTimeline: [],
            seatAfterTimeline: [],
            seatTimeline: [],
            candidateTimeline: [],
            winnersTimeline: [],
            winners: [],
        });
    });
    if (!partyMap.size) {
        return null;
    }

    var parties = Array.from(partyMap.values()).sort(function (a, b) {
        if (b.baseVotes !== a.baseVotes) {
            return b.baseVotes - a.baseVotes;
        }
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    var resolvedSequence = _resolveForumSequence(partyMap, sequenceRaw, seatTotal);
    var seatSequence = Array.isArray(resolvedSequence.sequence) ? resolvedSequence.sequence : [];
    if (resolvedSequence.seatTotal && Number.isFinite(resolvedSequence.seatTotal) && resolvedSequence.seatTotal > 0) {
        seatTotal = resolvedSequence.seatTotal;
    }
    if (Number.isFinite(seatTotal) && seatTotal > 0 && seatSequence.length > seatTotal) {
        seatSequence = seatSequence.slice(0, seatTotal);
    }

    /** @type {number[]} */
    var counts = [];
    var seenCounts = new Set();
    seatSequence.forEach(function (allocation, idx) {
        if (!allocation) {
            return;
        }
        var roundVal = parseNumeric(allocation.round);
        var fallbackRound = idx + 1;
        var resolvedRound = Number.isFinite(roundVal) && roundVal > 0 ? roundVal : fallbackRound;
        var key = String(resolvedRound);
        if (!seenCounts.has(key)) {
            counts.push(resolvedRound);
            seenCounts.add(key);
        } else {
            counts.push(fallbackRound);
        }
    });
    if (Number.isFinite(seatTotal) && seatTotal > 0 && counts.length > seatTotal) {
        counts = counts.slice(0, seatTotal);
    }
    if (counts.length < seatSequence.length) {
        seatSequence = seatSequence.slice(0, counts.length);
    }
    if (!counts.length) {
        var fallbackLength = Number.isFinite(seatTotal) && seatTotal > 0 ? seatTotal : parties.length;
        for (var idxCount = 0; idxCount < fallbackLength; idxCount += 1) {
            counts.push(idxCount + 1);
        }
    }

    var iterations = counts.length;
    /** @type {Record<string, number>} */
    var seatCounts = {};
    var maxDisplay = 0;

    for (var roundIdx = 0; roundIdx < iterations; roundIdx += 1) {
        parties.forEach(function (entry) {
            var seatsBefore = seatCounts[entry.token] || 0;
            var divisor = seatsBefore + 1;
            var effective = divisor > 0 ? entry.baseVotes / divisor : entry.baseVotes;
            var shareEffective = null;
            if (Number.isFinite(entry.voteShare)) {
                shareEffective = divisor > 0 ? entry.voteShare / divisor : entry.voteShare;
            }
            entry.displayTimeline.push(effective);
            entry.shareTimeline.push(Number.isFinite(shareEffective) ? shareEffective : null);
            entry.seatBeforeTimeline.push(seatsBefore);
            entry.seatAfterTimeline.push(seatsBefore);
            entry.seatTimeline.push(seatsBefore);
            entry.candidateTimeline.push('');
            entry.winnersTimeline.push(Array.isArray(entry.winners) ? entry.winners.slice() : []);
            if (Number.isFinite(effective) && effective > maxDisplay) {
                maxDisplay = effective;
            }
        });

        var allocation = seatSequence[roundIdx] || null;
        if (allocation && allocation.party) {
            var key = normalisePartyKey(allocation.party);
            var target = partyMap.get(key);
            if (target) {
                var seatsBefore = seatCounts[key] || 0;
                var seatsAfter = seatsBefore + 1;
                seatCounts[key] = seatsAfter;
                target.seatAfterTimeline[target.seatAfterTimeline.length - 1] = seatsAfter;
                target.seatTimeline[target.seatTimeline.length - 1] = seatsAfter;
                var candidateName = stripCandidateDagger(allocation.candidate_name || '');
                if (!candidateName) {
                    var rankVal = parseNumeric(allocation.candidate_rank);
                    var candidates = Array.isArray(target.listCandidates) ? target.listCandidates : [];
                    if (Number.isFinite(rankVal) && rankVal > 0) {
                        var match = candidates.find(function (/** @type {ForumListCandidate | null | undefined} */ item) {
                            return parseNumeric(item && item.rank) === rankVal;
                        });
                        if (match && match.name) {
                            candidateName = stripCandidateDagger(match.name);
                        }
                    }
                    if (!candidateName && candidates.length >= seatsAfter) {
                        var fallbackCandidate = candidates[seatsAfter - 1];
                        if (fallbackCandidate && fallbackCandidate.name) {
                            candidateName = stripCandidateDagger(fallbackCandidate.name);
                        }
                    }
                }
                var resolvedName = stripCandidateDagger(candidateName || '');
                target.candidateTimeline[target.candidateTimeline.length - 1] = resolvedName;
                if (!Array.isArray(target.winners)) {
                    target.winners = [];
                }
                if (!resolvedName) {
                    resolvedName = 'Seat ' + seatsAfter;
                }
                target.winners.push(resolvedName);
                target.winnersTimeline[target.winnersTimeline.length - 1] = target.winners.slice();
            }
        }
    }

    parties.forEach(function (entry) {
        if (!entry.displayTimeline.length) {
            entry.displayTimeline.push(entry.baseVotes);
            entry.shareTimeline.push(Number.isFinite(entry.voteShare) ? entry.voteShare : null);
            entry.seatBeforeTimeline.push(0);
            entry.seatAfterTimeline.push(0);
            entry.seatTimeline.push(0);
            entry.candidateTimeline.push('');
            entry.winnersTimeline.push([]);
        }
    });

    if (!counts.length) {
        counts.push(1);
    }

    var maxVote = maxDisplay > 0 ? maxDisplay : maxBase;
    if (!Number.isFinite(maxVote) || maxVote <= 0) {
        maxVote = 1;
    }

    return {
        counts: counts,
        parties: parties,
        maxVote: maxVote,
        seatTotal: seatTotal,
        sequence: seatSequence,
    };
}

/** The viewer's state machines (state-machines.mjs), which the host page hands over. */
function viewerMachines() {
    var machines = globalThis.civgraphViewerMachines;
    if (!machines) {
        throw new Error('STV viewer: the page did not hand over globalThis.civgraphViewerMachines (packages/map/stv-viewer/state-machines.mjs)');
    }
    return machines;
}

/** @param {ForumSource | null | undefined} constituency */
function animateForumElection(constituency) {
    window.__evAnimationPaused = false;
    var dataset = buildForumAnimationDataset(constituency);
    if (!dataset) {
        $("#animation").empty();
        $("#quota").text("No election data available.");
        $("#stageNumbers").empty();
        $("#seats-span").text('');
        return;
    }

    $("#count_matrix").empty().hide();
    $("#transfers").empty().hide();
    $("#transfers_constituency").empty().hide();

    var counts = Array.isArray(dataset.counts) ? dataset.counts : [];
    var parties = Array.isArray(dataset.parties) ? dataset.parties : [];
    var seatTotal = Number.isFinite(dataset.seatTotal) ? dataset.seatTotal : counts.length;
    if (!Number.isFinite(seatTotal) || seatTotal <= 0) {
        seatTotal = counts.length;
    }

    var voteWidth = 600;
    var leftPadding = 10;
    var nameSpace = 200;
    var startLeft = leftPadding + nameSpace;
    var topMargin = 20;
    var rowHeight = 30;
    var containerHeight = topMargin + parties.length * rowHeight;

    var animation = $("#animation");
    animation.height(containerHeight);
    $("#thepost").height(containerHeight).hide();
    $("#theline").height(1).show().css({
        top: 17 + (seatTotal * rowHeight),
        left: leftPadding,
        width: startLeft + voteWidth,
    });

    $("#quota").text("Seat allocation using D'Hondt method");
    $("#seats-span").text(seatTotal ? seatTotal : '');

    $(".candidateLabel").remove();
    $(".votes").remove();

    var stageContainer = $("#stageNumbers");
    stageContainer.empty();
    /** @type {ShimSet[]} */
    var stageNodes = [];
    counts.forEach(function (countValue, idx) {
        var display = Number.isFinite(countValue) ? countValue : (idx + 1);
        var marker = $("<div class='stageNumber'><p>" + escapeHtml(String(display)) + "</p></div>");
        marker.data('index', idx);
        stageContainer.append(marker);
        stageNodes.push(marker);
    });

    var state = {
        counts: counts.length,
        parties: parties,
        maxVote: dataset.maxVote,
        currentIndex: 0,
        playback: viewerMachines().forumPlayback.start(),
        stageNodes: stageNodes,
    };

    parties.forEach(function (entry, idx) {
        var top = topMargin + (idx * rowHeight);
        var label = $("<div class='candidateLabel forum-party-label'></div>");
        label.css({ top: top, left: leftPadding });
        decorateLabel(label, entry.colour);
        var nameSpan = $("<span class='forum-party-name'></span>");
        nameSpan.text(entry.name || '-');
        label.append(nameSpan);
        animation.append(label);

        var bar = $("<div class='votes forum-party-bar'></div>");
        bar.css({ top: top, left: startLeft, minWidth: '4px' });
        applyVoteColour(bar, entry.colour);
        animation.append(bar);

        entry.labelEl = label;
        entry.statusEl = null;
        entry.barEl = bar;
        if (!Number.isFinite(entry.voteShare) && entry.voteShare !== null && entry.voteShare !== undefined) {
            entry.voteShare = parseNumeric(entry.voteShare);
        }
    });

    // Publish a bounding box so the controller's _applyAnimationScale() can
    // shrink/zoom the animation to fit the results pane (the same path the
    // STV animation uses). Width is conservative — once the bars animate
    // out, _applyAnimationScale's geometry pass measures actual extents.
    var bbHeight = topMargin + parties.length * rowHeight + rowHeight;
    var bbWidth = startLeft + voteWidth + 40;
    animation.height(bbHeight);
    animation.width(bbWidth);
    animation.data('boundingBox', { width: bbWidth, height: bbHeight });

    /** @param {number | null | undefined} voteValue @param {number | null | undefined} shareValue @param {ForumParty | null | undefined} entry */
    function formatVoteWithShare(voteValue, shareValue, entry) {
        var numeric = Number.isFinite(voteValue) ? voteValue : (entry && Number.isFinite(entry.baseVotes) ? entry.baseVotes : 0);
        var pieces = [formatVoteNumber(numeric)];
        var shareNumeric = Number.isFinite(shareValue) ? shareValue : (entry && Number.isFinite(entry.voteShare) ? entry.voteShare : null);
        if (Number.isFinite(shareNumeric)) {
            pieces.push('(' + Number(shareNumeric).toFixed(2) + '%)');
        }
        return pieces.join(' ');
    }

    /** @param {number | undefined} seatCount */
    function seatLabel(seatCount) {
        if (!Number.isFinite(seatCount) || seatCount <= 0) {
            return '';
        }
        return seatCount === 1 ? '1 seat' : (seatCount + ' seats');
    }

    /** @param {string[] | undefined} names */
    function joinedNames(names) {
        if (!Array.isArray(names) || !names.length) {
            return '';
        }
        return names.join(', ');
    }

    /** @param {ForumParty} entry @param {number | undefined} seatCount @param {string[] | undefined} winnerNames @param {string} extra @param {number | undefined} voteValue @param {number | null | undefined} shareValue */
    function baseLabelWithSeats(entry, seatCount, winnerNames, extra, voteValue, shareValue) {
        var base = formatVoteWithShare(voteValue, shareValue, entry);
        if (!Number.isFinite(seatCount) || seatCount <= 0) {
            return base;
        }
        var segment = seatLabel(seatCount);
        var suffix = '';
        var namesJoined = joinedNames(winnerNames);
        if (namesJoined) {
            suffix = ' (' + namesJoined + ')';
        }
        var label = base + ' - ' + segment + suffix;
        if (extra) {
            label += ' ' + extra;
        }
        return label;
    }

    function clearForumTimers() {
        if (!Array.isArray(activeFinalStatusTimers)) {
            return;
        }
        while (activeFinalStatusTimers.length) {
            var timerId = activeFinalStatusTimers.pop();
            if (timerId) {
                window.clearTimeout(timerId);
            }
        }
    }

    function updateControls() {
        var atStart = state.currentIndex <= 0;
        var atEnd = state.currentIndex >= (state.counts ? state.counts - 1 : 0);
        var againBtn = $("#again");
        againBtn.toggleClass('disabled', atStart);
        againBtn.attr('aria-disabled', atStart ? 'true' : 'false');
        var stepBtn = $("#step");
        stepBtn.toggleClass('disabled', atEnd);
        stepBtn.attr('aria-disabled', atEnd ? 'true' : 'false');
        var pauseBtn = $("#pause-replay");
        pauseBtn.removeClass('fa-repeat');
        if (state.playback.state() === 'playing') {
            pauseBtn.removeClass('fa-play').addClass('fa-pause');
        } else {
            pauseBtn.removeClass('fa-pause').addClass('fa-play');
        }
    }

    /** @param {number} index @param {{ immediate?: boolean, restart?: boolean } | undefined} options */
    function renderFrame(index, options) {
        var immediate = options && options.immediate;
        var restartMode = options && options.restart;
        var animate = !immediate;
        var clamped = Math.max(0, Math.min(state.counts ? state.counts - 1 : 0, index));
        state.currentIndex = clamped;

        clearForumTimers();

        stageNodes.forEach(function (node, idx) {
            if (!node) { return; }
            if (idx < clamped) {
                node.addClass('completed').removeClass('active');
            } else if (idx === clamped) {
                node.addClass('active').removeClass('completed');
            } else {
                node.removeClass('active completed');
            }
        });

        parties.forEach(function (entry) {
            if (!entry || !entry.barEl) {
                return;
            }
            var timeline = Array.isArray(entry.displayTimeline) ? entry.displayTimeline : [];
            var shareTimeline = Array.isArray(entry.shareTimeline) ? entry.shareTimeline : [];
            var seatBeforeTimeline = Array.isArray(entry.seatBeforeTimeline) ? entry.seatBeforeTimeline : [];
            var seatAfterTimeline = Array.isArray(entry.seatAfterTimeline) ? entry.seatAfterTimeline : [];
            var winnersTimeline = Array.isArray(entry.winnersTimeline) ? entry.winnersTimeline : [];
            var value = timeline.length ? timeline[Math.min(clamped, timeline.length - 1)] : entry.baseVotes;
            if (!Number.isFinite(value)) {
                value = 0;
            }
            var shareValue = shareTimeline.length ? shareTimeline[Math.min(clamped, shareTimeline.length - 1)] : (Number.isFinite(entry.voteShare) ? entry.voteShare : null);
            var width = state.maxVote > 0 ? (value / state.maxVote) * voteWidth : 0;
            var widthPx = Math.max(4, width);
            if (animate) {
                entry.barEl.stop(true, true).animate({ width: widthPx }, 500);
            } else {
                entry.barEl.stop(true, true).css('width', widthPx);
            }
            var previousSeats = clamped > 0 && seatAfterTimeline.length ? seatAfterTimeline[Math.min(clamped - 1, seatAfterTimeline.length - 1)] : 0;
            var previousWinners = clamped > 0 && winnersTimeline.length ? winnersTimeline[Math.min(clamped - 1, winnersTimeline.length - 1)] : [];
            entry.barEl.text(baseLabelWithSeats(entry, previousSeats, previousWinners, '', value, shareValue));

            if (!animate) {
                if (!restartMode) {
                    var seatAfterImmediate = seatAfterTimeline.length ? seatAfterTimeline[Math.min(clamped, seatAfterTimeline.length - 1)] : previousSeats;
                    var winnersImmediate = winnersTimeline.length ? winnersTimeline[Math.min(clamped, winnersTimeline.length - 1)] : previousWinners;
                    entry.barEl.text(baseLabelWithSeats(entry, seatAfterImmediate, winnersImmediate, '', value, shareValue));
                }
                return;
            }

            var seatBefore = seatBeforeTimeline.length ? seatBeforeTimeline[Math.min(clamped, seatBeforeTimeline.length - 1)] : previousSeats;
            var seatAfter = seatAfterTimeline.length ? seatAfterTimeline[Math.min(clamped, seatAfterTimeline.length - 1)] : seatBefore;
            if (!Number.isFinite(seatAfter) || seatAfter <= /** @type {number} */ (seatBefore)) {
                return;
            }
            var winnersAfter = winnersTimeline.length ? winnersTimeline[Math.min(clamped, winnersTimeline.length - 1)] : [];
            var timer = window.setTimeout(function () {
                /** @type {ShimSet} */ (entry.barEl).text(baseLabelWithSeats(entry, seatAfter, winnersAfter, '(+1)', value, shareValue));
            }, 600);
            activeFinalStatusTimers.push(timer);
        });

        updateControls();
    }

    /** @param {number} index @param {{ immediate?: boolean, restart?: boolean } | undefined} options */
    function goTo(index, options) {
        renderFrame(index, options || { immediate: false });
    }

    /** @param {boolean} auto */
    function advance(auto) {
        if (!state.counts || state.counts <= 1) {
            return;
        }
        if (state.currentIndex >= state.counts - 1) {
            if (auto) {
                stopAuto();
            }
            return;
        }
        renderFrame(state.currentIndex + 1, {});
    }

    /** @param {{ freezeFrame?: boolean } | undefined} [options] */
    function stopAuto(options) {
        var opts = options || {};
        var freezeFrame = !!opts.freezeFrame;
        if (typeof loop !== 'undefined' && loop) {
            clearInterval(loop);
        }
        loop = undefined;
        state.playback.to(freezeFrame ? 'frozen' : 'stopped');
        window.__evAnimationPaused = freezeFrame;
        updateControls();
    }

    function startAuto() {
        if (typeof loop !== 'undefined' && loop) {
            clearInterval(loop);
        }
        window.__evAnimationPaused = false;
        var resumeFrozenFrame = state.playback.state() === 'frozen';
        state.playback.to('playing');
        if (resumeFrozenFrame) {
            // Resume the interrupted frame from its frozen midpoint first.
            renderFrame(state.currentIndex, { immediate: false });
        }
        updateControls();
        loop = window.setInterval(function () {
            advance(true);
        }, 4000);
    }

    $("#pause-replay").off('click').on('click', function (event) {
        event.preventDefault();
        if (state.playback.state() !== 'frozen') {
            stopAuto({ freezeFrame: true });
        } else {
            startAuto();
        }
    });

    $("#step").off('click').on('click', function (event) {
        event.preventDefault();
        stopAuto({ freezeFrame: false });
        advance(false);
    });

    $("#again").off('click').on('click', function (event) {
        event.preventDefault();
        stopAuto({ freezeFrame: false });
        goTo(0, { immediate: false, restart: true });
    });

    stageNodes.forEach(function (node) {
        if (!node) {
            return;
        }
        node.off('click').on('click', function (/** @type {Event} */ event) {
            event.preventDefault();
            event.stopPropagation();
            var idx = parseInt($(this).data('index'), 10);
            if (!Number.isFinite(idx)) {
                idx = 0;
            }
            stopAuto({ freezeFrame: false });
            goTo(idx, { immediate: true });
        });
    });

    renderFrame(0, { immediate: false, restart: true });
        if (state.counts > 1) {
        startAuto();
    } else {
        stopAuto();
    }
}

/** @param {string[]} target @param {unknown} value */
function pushNonEmptyString(target, value) {
    if (!target || !Array.isArray(target)) {
        return;
    }
    if (value === null || typeof value === 'undefined') {
        return;
    }
    var stringValue = value;
    if (typeof stringValue === 'number' && isFinite(stringValue)) {
        stringValue = String(stringValue);
    }
    if (typeof stringValue !== 'string') {
        return;
    }
    var trimmed = stringValue.trim();
    if (!trimmed) {
        return;
    }
    target.push(trimmed);
}

/** @param {unknown} canonicalValue */
function canonicalMatchesNonTransferable(canonicalValue) {
    if (typeof canonicalValue !== 'string' || !canonicalValue) {
        return false;
    }
    if (canonicalValue === NON_TRANSFERABLE_CANONICAL) {
        return true;
    }
    if (canonicalValue.indexOf(NON_TRANSFERABLE_CANONICAL) !== -1) {
        return true;
    }
    if (canonicalValue.indexOf('nontransferrable') !== -1) {
        return true;
    }
    return false;
}

/** @param {unknown} candidateId */
function canonicalCandidateIdentifier(candidateId) {
    if (candidateId === null || typeof candidateId === 'undefined') {
        return '';
    }
    return String(candidateId)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

/** @param {CountRow | null | undefined} row @param {unknown} candidateId */
function collectNonTransferableHints(row, candidateId) {
    /** @type {string[]} */
    var hints = [];
    pushNonEmptyString(hints, candidateId);
    if (!row || typeof row !== 'object') {
        return hints;
    }
    var candidateNameFields = [
        'Candidate_Id', 'CandidateID', 'Candidate', 'Candidate_Name', 'CandidateName',
        'Name', 'Firstname', 'FirstName', 'Surname', 'LastName',
        'Party_Name', 'PartyName', 'Party', 'Party_Id', 'PartyID', 'PartyIdentifier',
        'Transfer_To', 'TransferTo'
    ];
    for (var idx = 0; idx < candidateNameFields.length; idx++) {
        var field = candidateNameFields[idx];
        if (row.hasOwnProperty(/** @type {string} */ (field))) {
            pushNonEmptyString(hints, row[/** @type {string} */ (field)]);
        }
    }
    var first = '';
    if (typeof row['Firstname'] === 'string') {
        first = row['Firstname'];
    } else if (typeof row['FirstName'] === 'string') {
        first = row['FirstName'];
    }
    var last = '';
    if (typeof row['Surname'] === 'string') {
        last = row['Surname'];
    } else if (typeof row['LastName'] === 'string') {
        last = row['LastName'];
    }
    if (first || last) {
        pushNonEmptyString(hints, (first + ' ' + last).trim());
        pushNonEmptyString(hints, (last + ', ' + first).trim());
    }
    return hints;
}

/** @param {CountRow | null | undefined} row @param {unknown} candidateId */
function rowMatchesNonTransferable(row, candidateId) {
    var hints = collectNonTransferableHints(row, candidateId);
    for (var idx = 0; idx < hints.length; idx++) {
        var canonical = canonicalCandidateIdentifier(hints[idx]);
        if (canonicalMatchesNonTransferable(canonical)) {
            return true;
        }
    }
    return false;
}

/** @param {unknown} rawCandidateId @param {CountRow | null | undefined} row */
function normaliseCandidateIdentifier(rawCandidateId, row) {
    if (rowMatchesNonTransferable(row, rawCandidateId)) {
        return NON_TRANSFERABLE_CANONICAL;
    }
    if (rawCandidateId === null || typeof rawCandidateId === 'undefined') {
        return '';
    }
    if (typeof rawCandidateId === 'string') {
        return rawCandidateId;
    }
    if (typeof rawCandidateId === 'number' && isFinite(rawCandidateId)) {
        return String(rawCandidateId);
    }
    return String(rawCandidateId);
}

/** @param {unknown} previousVotes @param {unknown} transferVotes @param {unknown} finalVotes @param {unknown} scaleFactor @returns {SliceGeometry} */
function computeRecipientSliceGeometry(previousVotes, transferVotes, finalVotes, scaleFactor) {
    var safeScale = (typeof scaleFactor === 'number' && isFinite(scaleFactor) && scaleFactor > 0) ? scaleFactor : 0;
    var safePrevious = (typeof previousVotes === 'number' && isFinite(previousVotes)) ? previousVotes : 0;
    var safeTransfer = (typeof transferVotes === 'number' && isFinite(transferVotes)) ? transferVotes : 0;
    var safeFinal = (typeof finalVotes === 'number' && isFinite(finalVotes)) ? finalVotes : 0;

    if (safeTransfer < 0) {
        safeTransfer = 0;
    }

    var previousWidth = Math.max(safePrevious, 0) * safeScale;
    var sliceWidth = Math.max(safeTransfer, 0) * safeScale;
    var finalWidth = Math.max(safeFinal, 0) * safeScale;
    var animationWidth = previousWidth + sliceWidth;
    var targetBarWidth = Math.max(finalWidth, animationWidth);
    var sliceLeft = targetBarWidth - sliceWidth;

    return {
        previousWidth: previousWidth,
        sliceWidth: sliceWidth,
        finalWidth: finalWidth,
        animationWidth: animationWidth,
        targetBarWidth: targetBarWidth,
        sliceLeft: sliceLeft,
    };
}

if (typeof window !== 'undefined') {
    window.computeRecipientSliceGeometry = computeRecipientSliceGeometry;
}

/** @param {unknown} value */
function isWholeNumber(value) {
    if (value === null || typeof value === 'undefined') {
        return false;
    }
    var numeric = Number(value);
    if (!isFinite(numeric)) {
        return false;
    }
    return Math.abs(numeric - Math.round(numeric)) < 1e-6;
}

/** @param {unknown} value @param {boolean} [forceDecimals] */
function formatVoteNumber(value, forceDecimals) {
    if (value === null || typeof value === 'undefined') {
        return forceDecimals ? '0.00' : '0';
    }
    var numeric = Number(value);
    if (!isFinite(numeric)) {
        return forceDecimals ? '0.00' : '0';
    }
    var formatted;
    if (forceDecimals) {
        formatted = numeric.toFixed(2);
    } else if (isWholeNumber(numeric)) {
        formatted = Math.round(numeric).toString();
    } else {
        formatted = numeric.toFixed(2);
    }
    return numberWithCommas(formatted);
}

/** @param {unknown} value @returns {string | null} */
function normaliseColour(value) {
    if (!value) {
        return null;
    }
    var hex = value.toString().trim();
    if (!hex) {
        return null;
    }
    if (hex[0] !== '#') {
        hex = '#' + hex;
    }
    if (hex.length === 4) {
        var expanded = '#';
        for (var i = 1; i < hex.length; i++) {
            expanded += /** @type {string} */ (hex[i]) + hex[i];
        }
        hex = expanded;
    }
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
        return hex.toUpperCase();
    }
    return null;
}

/** @param {ShimSet} element @param {unknown} colour */
function applyVoteColour(element, colour) {
    var resolved = normaliseColour(colour);
    if (!resolved) {
        return;
    }
    element.css({
        background: resolved,
        fill: resolved,
        color: /** @type {string} */ (VIEWER_COLOURS.voteInk),
        textShadow: /** @type {string} */ (VIEWER_COLOURS.voteInkShadow),
    });
}

/** @param {ShimSet} element @param {unknown} colour */
function decorateLabel(element, colour) {
    var resolved = normaliseColour(colour);
    if (!resolved) {
        return;
    }
    element.css({
        borderLeft: '6px solid ' + resolved,
        paddingLeft: '8px',
    });
}

/** @param {unknown} value @returns {number | null} */
function parseNumeric(value) {
    if (value === null || typeof value === 'undefined') {
        return null;
    }
    if (typeof value === 'number') {
        return isFinite(value) ? value : null;
    }
    if (typeof value === 'string') {
        var trimmed = value.trim();
        if (!trimmed) {
            return null;
        }
        var parsed = parseFloat(trimmed);
        return isNaN(parsed) ? null : parsed;
    }
    if (typeof value === 'object' && value !== null && typeof value.valueOf === 'function') {
        try {
            var numeric = Number(value.valueOf());
            return isFinite(numeric) ? numeric : null;
        } catch (err) {
            return null;
        }
    }
    return null;
}

/** @param {unknown} label */
function normalisePartyKey(label) {
    if (label === null || typeof label === 'undefined') {
        return '';
    }
    // Lowercase + strip diacritics so 'Sinn Féin' and 'Sinn Fein' (and any
    // future variant the data might carry) collapse to the same lookup key.
    return label.toString()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .trim()
        .toLowerCase();
}

// copy-of: packages/core/src/html.js (a classic script cannot import it; tests/unit/viewer-package-copies.test.mjs keeps it identical)
/** @param {unknown} value */ // arch-ok R2: a classic script cannot import core's escapeHtml; the copy is held to it by its parity test
function escapeHtml(value) {
    if (value === null || typeof value === 'undefined') {
        return '';
    }
    return value.toString().replace(/[&<>"']/g, function (/** @type {string} */ match) {
        switch (match) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            case "'": return '&#39;';
            default: return match;
        }
    });
}

// The colours this script draws with come from the host page, as a classic script cannot import the
// registries: the map app (packages/map/app/election-manager.js) sets globalThis.civgraphViewerColours
// before it loads this file, from the colours registry's `viewer` palette and the parties registry's
// `viewer` table (data/registries/colours.json, data/registries/parties/palettes.json), as [label, colour]
// rows in order; where two labels fold alike the later row wins.
var VIEWER_COLOURS = /** @type {ViewerColours & { parties: ReadonlyArray<readonly [string, string]> }} */ (globalThis.civgraphViewerColours || { parties: [] });

/** @type {Record<string, string>} */
var PARTY_COLOUR_MAP = {};
VIEWER_COLOURS.parties.forEach(function (row) {
    PARTY_COLOUR_MAP[normalisePartyKey(row[0])] = row[1];
});

/** @param {unknown} label @returns {string} */
function getPartyColour(label) {
    var key = normalisePartyKey(label || '');
    return /** @type {string} */ (PARTY_COLOUR_MAP[key] || VIEWER_COLOURS.unknownParty);
}

/** @param {Record<string | number, Record<string, CountEntry> | undefined>} container @param {number | string} countNumber @param {string} candidateId @returns {CountEntry | null | undefined} */
function getCountEntry(container, countNumber, candidateId) {
    if (!container.hasOwnProperty(countNumber)) {
        return null;
    }
    var entry = container[countNumber];
    if (!entry) {
        return null;
    }
    if (!entry.hasOwnProperty(candidateId)) {
        return null;
    }
    return entry[candidateId];
}

/** @param {number} previousTotal @param {number} finalTotal @param {string | null} statusText @param {number} [totalWidth] @param {number} [deltaWidth] @param {boolean} [forceDecimals] */
function buildTransferDisplayText(previousTotal, finalTotal, statusText, totalWidth, deltaWidth, forceDecimals) {
    var safePrevious = isFinite(previousTotal) ? previousTotal : 0;
    var safeFinal = isFinite(finalTotal) ? finalTotal : safePrevious;
    var delta = safeFinal - safePrevious;

    // Pad a formatted number to a fixed width with non-breaking spaces
    function padTo(/** @type {number} */ n, /** @type {number} */ w) {
        var s = formatVoteNumber(n, forceDecimals);
        // Right-pad integers with 3 NBSP for '.XX' so decimal points align
        if (forceDecimals && s.indexOf('.') === -1) s += '\u00a0\u00a0\u00a0';
        while (w > 0 && s.length < w) s = '\u00a0' + s;
        return s;
    }
    // Create a blank run of w non-breaking spaces
    function blank(/** @type {number} */ w) {
        var s = '';
        for (var i = 0; i < w; i++) s += '\u00a0';
        return s;
    }

    var tw = totalWidth || 0;
    var dw = deltaWidth || tw;

    var html;
    if (delta > 0 && safePrevious > 0) {
        html = padTo(safePrevious, tw) + ' + ' + padTo(delta, dw);
    } else if (delta > 0) {
        // First count: show just the number, but always reserve '+ delta' column space
        html = padTo(delta, tw) + blank(3 + dw);
    } else {
        html = padTo(safeFinal, tw);
        // Always pad blank space where '+ delta' column would be
        if (dw > 0) {
            html += blank(3 + dw); // 3 for ' + ', dw for delta column
        }
    }
    if (compactTransferText) {
        html = padTo(safeFinal, 0);
    }
    if (statusText) {
        html += ' <span style="font-family:Inter,sans-serif;">' + statusText + '</span>';
    }
    return html;
}

/** @param {CountEntry | null | undefined} entry */
function getDisplayStatus(entry) {
    if (!entry) {
        return "";
    }
    if (typeof entry.displayStatus === 'string') {
        return entry.displayStatus;
    }
    if (typeof entry.status === 'string') {
        return entry.status;
    }
    return "";
}

/** @param {CountEntry | null | undefined} entry */
function getFinalStatus(entry) {
    if (!entry) {
        return "";
    }
    if (typeof entry.finalStatus === 'string' && entry.finalStatus) {
        return entry.finalStatus;
    }
    if (typeof entry.status === 'string') {
        return entry.status;
    }
    return "";
}

/** @param {unknown} selectionOrYear @param {string} [constituencyFolder] */
function animateStages(selectionOrYear, constituencyFolder) {

    window.__evAnimationPaused = false;
    clearInterval(loop);
    loop = undefined;
    if (activeFinalStatusTimers && activeFinalStatusTimers.length) {
        for (var timerIdx = 0; timerIdx < activeFinalStatusTimers.length; timerIdx++) {
            window.clearTimeout(activeFinalStatusTimers[timerIdx]);
        }
        activeFinalStatusTimers = [];
    }
    $("#animation .votes, #animation .candidateLabel").stop(true, true);
    $("#animation").empty();
    $("#animation").append("<div id='thepost' />")
    $("#animation").append("<div id='theline' />")
    var playButton = $("#pause-replay");
    playButton.off();
    playButton.removeClass("fa-play fa-repeat").addClass("fa-pause");
    $("#stageNumbers").off('click');
    $("#stageNumbers").html("");
    $("#quota").text("Loading election dataÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â¦");
    $("#count_matrix").empty();
    $("#transfers").empty();
    var transfersHeading = $("#transfers_constituency");
    if (transfersHeading.length) {
        transfersHeading.text('');
    }
    var speed = 1;
    var leftPadding = 10;
    var nameSpace = 200;
    var layoutOptions = /** @type {Pick<StvSelection, 'maxWidth' | 'scale' | 'fit' | 'compact'>} */ ((typeof selectionOrYear === 'object' && selectionOrYear !== null) ? selectionOrYear : {});
    // Accept dynamic maxWidth from caller to fit the results pane
    var maxWidth = layoutOptions.maxWidth ? layoutOptions.maxWidth : 0;
    // The fitted layout (map UI review, 28 Nov 2026): the map app lays the animation out again at
    // the size of its pane rather than shrinking a fixed layout with a CSS transform. `scale` sizes
    // every row, column and font (the CSS reads it as --ev-k on the container); `fit` keeps the
    // bars and their text inside maxWidth; `compact` (a phone) drops the percentage column and the
    // "+ transfer" figures, which By Count lists.
    var layoutScale = layoutOptions.scale > 0 ? Math.min(1, layoutOptions.scale) : 1;
    var fitLayout = Boolean(layoutOptions.fit) && maxWidth > 0;
    var compactLayout = fitLayout && Boolean(layoutOptions.compact);
    compactTransferText = compactLayout;
    // Scale nameSpace down on narrow panes: use 35% of maxWidth, capped at 80-200px
    if (maxWidth > 0) {
        nameSpace = Math.min(Math.round(200 * layoutScale), Math.max(Math.round(80 * layoutScale), Math.floor(maxWidth * (compactLayout ? 0.42 : 0.35))));
        leftPadding = 5; // tighter padding on constrained panes
    }
    var pctWidth = compactLayout ? 0 : Math.round(110 * layoutScale); // width of percentage column between names and bars
    var startLeft = leftPadding + nameSpace + pctWidth;
    var rightMargin = maxWidth > 0 ? 5 : 10;
    var voteWidth = maxWidth > 0 ? Math.max(maxWidth - leftPadding - nameSpace - pctWidth - rightMargin, 60) : 400;
    var postPosition = leftPadding + nameSpace + pctWidth + voteWidth;
    var running = true;
    var earlyStage = true;
    var topMargin = Math.round(50 * layoutScale); // extra space above first candidate for quota header/bracket
    var rowHeight = Math.max(14, Math.round(35 * layoutScale)); // vertical spacing per candidate row (must accommodate font descenders)
    var barHeight = Math.round(25 * layoutScale);

    var useLegacyPath = true;
    var requestUrl;
    if (typeof selectionOrYear === 'object' && selectionOrYear !== null && !Array.isArray(selectionOrYear)) {
        var selection = /** @type {StvSelection} */ (selectionOrYear);
        requestUrl = '/api/election?date=' + encodeURIComponent(selection.date) +
            '&elected_body=' + encodeURIComponent(selection.electedBody) +
            '&constituency=' + encodeURIComponent(selection.constituency);
        useLegacyPath = false;
    } else {
        var year = selectionOrYear;
        requestUrl = '/' + year + "/constituency/" + constituencyFolder + "/ResultsJson.json";
    }

    var nonTransferableBaseOrder = /** @type {number | null} */ (null);
    var nonTransferableCandidateId = null;
    var nonTransferableTotalsByRound = /** @type {Record<number, number>} */ ({});
    var nonTransferableOutgoingByRound = /** @type {Record<number, number>} */ ({});
    var nonTransferableIncomingByRound = /** @type {Record<number, number>} */ ({});
    var nonTransferableResidualsByRound = /** @type {Record<number, number>} */ ({});
    var excludedBeforeFinalRound = /** @type {Record<string, boolean>} */ ({});
    var finalRoundSliceCounter = 0;
    var finalStatusUpdateTimer = /** @type {number | null} */ (null);
    var completedReorderRounds = /** @type {Record<number, boolean>} */ ({});
    var pendingTransferSlices = 0;
    var previousTotalsByCandidate = /** @type {Record<string, number>} */ ({});
    var manualExclusionRounds = /** @type {Record<string, number>} */ ({});
    var EXCLUSION_TOLERANCE = 0.05;
    var frozenExclusionOrders = /** @type {Record<string, number>} */ ({});
    var deferredElectionStatuses = /** @type {Record<number, Record<string, DeferredStatus>>} */ ({});

    var json = (function () {
        var json = /** @type {ElectionPayload | null} */ (null);
        $.ajax({
            'async': false,
            'global': false,
            'url': requestUrl,
            'dataType': "json",
            'success': function (data) {
                json = /** @type {ElectionPayload} */ (data);
            },

        })
            .fail(function (e) {
                console.log('failed log', e);
                if (!useLegacyPath) {
                    $("#animation").empty();
                    $("#quota").text("No election found");
                    $("#stageNumbers").html("");
                    $("#count_matrix").empty();
                    $("#transfers").empty();
                    if (transfersHeading.length) {
                        transfersHeading.text('');
                    }
                    playButton.removeClass("fa-pause fa-repeat");
                    if (!playButton.hasClass("fa-play")) {
                        playButton.addClass("fa-play");
                    }
                }
            });
        return json;
    })();
    if (json && json.Constituency && json.Constituency.is_forum_election) {
        animateForumElection(json.Constituency);
        return;
    }
    if (!json || !json.Constituency || !json.Constituency.countGroup || !json.Constituency.countGroup.length) {
        if (!useLegacyPath) {
            $("#animation").empty();
            if (!$("#quota").text()) {
                $("#quota").text("No election found");
            }
            $("#stageNumbers").html("");
            $("#count_matrix").empty();
            $("#transfers").empty();
            if (transfersHeading.length) {
                transfersHeading.text('');
            }
            playButton.removeClass("fa-pause fa-repeat");
            if (!playButton.hasClass("fa-play")) {
                playButton.addClass("fa-play");
            }
        }
        return;
    }
    // These two were inside if (json.Constituency.countGroup.length) { } until 5 Dec 2026 (w41-r7-stv);
    // the return above leaves only files with a count group, so that if was always true.
    var constituency = json.Constituency.countInfo;
    var data = json.Constituency.countGroup;

    if (constituency) {
        //set the top right bit

        var totalPoll = safeNumber(constituency["Total_Poll"]);
        var totalElectorate = safeNumber(constituency["Total_Electorate"]);
        var quotaValue = safeNumber(constituency["Quota"]);
        var validPoll = safeNumber(constituency["Valid_Poll"]);
        var spoiledVotes = safeNumber(constituency["Spoiled"]);
        // Fallback: if Spoiled isn't directly available, calculate from Total_Poll - Valid_Poll
        if (spoiledVotes === null && totalPoll !== null && validPoll !== null && totalPoll > validPoll) {
            spoiledVotes = totalPoll - validPoll;
        }
        var didNotVote = (totalElectorate !== null && totalPoll !== null && totalElectorate > totalPoll)
            ? (totalElectorate - totalPoll) : null;
        // Use the largest possible value for padding width (electorate is widest)
        var maxVoteValue = Math.max(validPoll || 0, totalPoll || 0, totalElectorate || 0);
        // +3 accounts for '.XX' decimal suffix on fractional vote totals
        var maxVoteFormatWidth = formatVoteNumber(maxVoteValue).length + 3;
        var maxDeltaFormatWidth = maxVoteFormatWidth; // same width for delta column
        var seats = parseInt(constituency["Number_Of_Seats"], 10);
        if (isNaN(seats) || seats < 0) {
            seats = 0;
        }

        var quotaTextParts = [];
        if (totalPoll !== null) {
            var turnoutText = '';
            if (totalElectorate !== null && totalElectorate > 0) {
                turnoutText = ' (' + ((totalPoll / totalElectorate) * 100).toFixed(2) + '%)';
            }
            quotaTextParts.push('Turnout: ' + formatVoteNumber(totalPoll) + turnoutText);
        }
        if (quotaValue !== null) {
            quotaTextParts.push('Quota: ' + formatVoteNumber(quotaValue));
        }
        if (quotaTextParts.length) {
            $("#quota").text(quotaTextParts.join(' '));
        } else {
            $("#quota").text("Turnout and quota data unavailable");
        }

        $("#seats-span").text(seats ? seats : '');
        $("#theline").css({ top: topMargin + seats * rowHeight - 5 });
        $("#theline").width(postPosition); // initial width, updated after quota calc

        var qFactor = 0; // all actual vote counts are multiplied by this to get a div width in proportion
        var quotaLinePosition = /** @type {number | null} */ (null);

        /**
         * The data gets parsed into two dictionaries containing snippets of the following form
         * candidate data object of the form {
         *  id:String,     candidate's id in data
         *  name:String,   candidate's name
         *  status:String, is the candidate elected or excluded
         *  party:String   party string suitable to use as html/css class
         * }
         *
         * countData of the form {
         *  total:Number,      the total for a candidate at specfic round of the count
         *  status:String,     the status of the candidate at specfic round
         *  order:Number       a candidates order at a specfic round
         *  transfers:Boolean  does this candidate transfer in this round
         * }
         **/

        var candidatesDict = /** @type {Record<string, CandidateMeta>} */ ({}); //Dictionary of candidates {} id as key
        var candidates = /** @type {CandidateMeta[]} */ ([]);    //Array of candidates in order first seen in data
        var countDict = /** @type {Record<string | number, Record<string, CountEntry>>} */ ({});     //Dictionary of counts, first level key is count number, which points to a dict of countData with key candidate id
        var transferDict = /** @type {Record<string | number, Record<string, number>>} */ ({});    //Corresponding dictionary of transfers indexed by [count number][candidate id]

        var counts = 1;
        var maxTotalVotes = 0;
        var secondMaxTotalVotes = 0;

        //loop through all the data and populate the various dictionaries
        for (var i = 0; i < data.length; i++) {
            var countKey = /** @type {string | number} */ (/** @type {CountRow} */ (data[i])["Count_Number"]);
            if (!(countKey in countDict)) {
                countDict[countKey] = {};
            }
            if (!(countKey in transferDict)) {
                transferDict[countKey] = {};
            }
            var totalVotes = safeNumber(/** @type {CountRow} */ (data[i])["Total_Votes"]);
            if (totalVotes === null) {
                totalVotes = 0;
            }
            if (totalVotes > maxTotalVotes) {
                secondMaxTotalVotes = maxTotalVotes;
                maxTotalVotes = totalVotes;
            } else if (totalVotes > secondMaxTotalVotes) {
                secondMaxTotalVotes = totalVotes;
            }
            var transferValue = safeNumber(/** @type {CountRow} */ (data[i])["Transfers"]);
            if (transferValue === null) {
                transferValue = 0;
            }
            var partyColour = /** @type {CountRow} */ (data[i])["Party_Colour"] || null;
            var rawCandidateId = /** @type {CountRow} */ (data[i])["Candidate_Id"];
            var candidateId = normaliseCandidateIdentifier(rawCandidateId, /** @type {CountRow} */ (data[i]));
            var candidateIsNonTransferable = canonicalMatchesNonTransferable(canonicalCandidateIdentifier(candidateId));
            if (candidateIsNonTransferable) {
                nonTransferableCandidateId = candidateId;
            }
            var parsedCount = parseInt(countKey, 10);
            if (isNaN(parsedCount)) {
                var countMatch = String(countKey || "").match(/\d+/);
                if (countMatch && countMatch.length) {
                    parsedCount = parseInt(countMatch[0], 10);
                }
            }
            if (!isFinite(parsedCount)) {
                parsedCount = 0;
            }
            var statusText = /** @type {string} */ ((typeof (/** @type {CountRow} */ (data[i])["Status"]) === "string") ? /** @type {CountRow} */ (data[i])["Status"] : "");
            if (!candidateIsNonTransferable && statusText === "Excluded" && !manualExclusionRounds.hasOwnProperty(candidateId)) {
                manualExclusionRounds[candidateId] = parsedCount > 0 ? parsedCount : 1;
            }
            var previousTotal = null;
            if (parsedCount > 1) {
                if (previousTotalsByCandidate.hasOwnProperty(candidateId)) {
                    previousTotal = previousTotalsByCandidate[candidateId];
                }
                if (previousTotal === null || typeof previousTotal === 'undefined') {
                    var previousEntry = getCountEntry(countDict, parsedCount - 1, candidateId);
                    if (previousEntry && isFinite(previousEntry["total"])) {
                        previousTotal = previousEntry["total"];
                    }
                }
            }
            var shouldFlagExcluded = false;
            if (!candidateIsNonTransferable && transferValue < 0) {
                var baseline = previousTotal;
                if ((baseline === null || typeof baseline === 'undefined') && parsedCount <= 1) {
                    baseline = totalVotes;
                }
                if (baseline !== null && typeof baseline !== 'undefined' && isFinite(baseline)) {
                    if (Math.abs(Math.abs(transferValue) - Math.abs(baseline)) <= EXCLUSION_TOLERANCE) {
                        shouldFlagExcluded = true;
                    }
                }
            }
            if (!candidateIsNonTransferable && !shouldFlagExcluded) {
                var previousWasPositive = previousTotal !== null && typeof previousTotal !== 'undefined' && isFinite(previousTotal) && previousTotal > EXCLUSION_TOLERANCE;
                var currentIsZero = totalVotes !== null && typeof totalVotes !== 'undefined' && isFinite(totalVotes) && Math.abs(totalVotes) <= EXCLUSION_TOLERANCE;
                if (previousWasPositive && currentIsZero && transferValue <= 0) {
                    shouldFlagExcluded = true;
                }
            }
            if (!candidateIsNonTransferable && shouldFlagExcluded) {
                var effectiveRound = parsedCount > 0 ? parsedCount : 1;
                manualExclusionRounds[candidateId] = effectiveRound;
            }
            if (parsedCount > 0 && candidateIsNonTransferable) {
                nonTransferableTotalsByRound[parsedCount] = isFinite(totalVotes) ? totalVotes : 0;
            }
            if (parsedCount > 1 && !candidateIsNonTransferable) {
                var numericTransfer = isFinite(transferValue) ? transferValue : 0;
                if (numericTransfer < 0) {
                    var outgoing = Math.abs(numericTransfer);
                    if (!nonTransferableOutgoingByRound.hasOwnProperty(parsedCount)) {
                        nonTransferableOutgoingByRound[parsedCount] = 0;
                    }
                    /** @type {number} */ (nonTransferableOutgoingByRound[parsedCount]) += outgoing;
                } else if (numericTransfer > 0) {
                    if (!nonTransferableIncomingByRound.hasOwnProperty(parsedCount)) {
                        nonTransferableIncomingByRound[parsedCount] = 0;
                    }
                    /** @type {number} */ (nonTransferableIncomingByRound[parsedCount]) += numericTransfer;
                }
            } else if (parsedCount > 1 && candidateIsNonTransferable && transferValue > 0) {
                if (!nonTransferableIncomingByRound.hasOwnProperty(parsedCount)) {
                    nonTransferableIncomingByRound[parsedCount] = 0;
                }
                /** @type {number} */ (nonTransferableIncomingByRound[parsedCount]) += transferValue;
            }
            if (!candidateIsNonTransferable && manualExclusionRounds.hasOwnProperty(candidateId)) {
                var exclusionRound = /** @type {number} */ (manualExclusionRounds[candidateId]);
                if (exclusionRound && exclusionRound > 1) {
                    for (var rewind = 1; rewind < exclusionRound; rewind++) {
                        if (!countDict.hasOwnProperty(rewind)) {
                            continue;
                        }
                        if (!/** @type {Record<string, CountEntry>} */ (countDict[rewind]).hasOwnProperty(candidateId)) {
                            continue;
                        }
                        var rewindEntry = /** @type {Record<string, CountEntry>} */ (countDict[rewind])[candidateId];
                        if (!rewindEntry || typeof rewindEntry["status"] !== "string") {
                            continue;
                        }
                        var rewindLower = rewindEntry["status"].toLowerCase();
                        if (rewindLower === "excluded" || rewindLower === "eliminated") {
                            rewindEntry["status"] = "";
                            rewindEntry.displayStatus = "";
                            rewindEntry.finalStatus = "";
                        }
                    }
                }
                if (parsedCount >= exclusionRound) {
                    statusText = "Excluded";
                } else {
                    var loweredStatus = typeof statusText === 'string' ? statusText.toLowerCase() : "";
                    if (loweredStatus === "excluded" || loweredStatus === "eliminated") {
                        statusText = "";
                    }
                }
            }
            /** @type {Record<string, CountEntry>} */ (countDict[countKey])[candidateId] = {
                total: totalVotes,
                status: statusText,
                displayStatus: statusText,
                finalStatus: statusText,
                order: 0,
                transfers: ((statusText == "Excluded" && transferValue < 0) ||
                    (statusText == "Elected" && transferValue < 0))
            };
            /** @type {Record<string, number>} */ (transferDict[countKey])[candidateId] = Math.max(0, transferValue);

            if (!(candidateId in candidatesDict)) {
                var party = /** @type {CountRow} */ (data[i])["Party_Name"];
                if (typeof (party) != "string" || candidateIsNonTransferable) { party = candidateIsNonTransferable ? "NonTransferable" : "Non-Party"; }
                party = party.replace(/\s+/g, "-");
                if (partyColour) {
                    partyColour = normaliseColour(partyColour);
                }
                var firstName = typeof (/** @type {CountRow} */ (data[i])["Firstname"]) === "string" ? stripCandidateDagger(/** @type {CountRow} */ (data[i])["Firstname"]) : "";
                var surname = typeof (/** @type {CountRow} */ (data[i])["Surname"]) === "string" ? stripCandidateDagger(/** @type {CountRow} */ (data[i])["Surname"]) : "";
                var displayName = stripCandidateDagger((firstName + " " + surname).trim());
                if (!displayName && typeof /** @type {CountRow} */ (data[i])["Candidate_Name"] === 'string') {
                    displayName = stripCandidateDagger(/** @type {CountRow} */ (data[i])["Candidate_Name"]);
                }
                if (!displayName && typeof /** @type {CountRow} */ (data[i])["Candidate"] === 'string') {
                    displayName = stripCandidateDagger(/** @type {CountRow} */ (data[i])["Candidate"]);
                }
                if (!displayName) {
                    displayName = candidateIsNonTransferable ? "Non-transferable" : "";
                }
                candidates.push({
                    name: displayName,
                    id: candidateId,
                    status: statusText,
                    displayStatus: statusText,
                    finalStatus: statusText,
                    party: party,
                    colour: partyColour,
                    fixedPosition: candidateIsNonTransferable
                });
                candidatesDict[candidateId] = {
                    name: displayName,
                    id: candidateId,
                    status: statusText,
                    displayStatus: statusText,
                    finalStatus: statusText,
                    party: party,
                    colour: partyColour,
                    fixedPosition: candidateIsNonTransferable,
                    electedRound: null,
                    excludedRound: null
                };
            } else if (candidatesDict[candidateId]) {
                ensureRoundMetadata(/** @type {CandidateMeta} */ (candidatesDict[candidateId]));
                /** @type {CandidateMeta} */ (candidatesDict[candidateId]).status = statusText;
                /** @type {CandidateMeta} */ (candidatesDict[candidateId]).displayStatus = statusText;
                /** @type {CandidateMeta} */ (candidatesDict[candidateId]).finalStatus = statusText;
            }
            previousTotalsByCandidate[candidateId] = totalVotes;
            counts = Math.max(counts, parsedCount);
            recordStatusRound(candidateId, statusText, parsedCount);
        }

        for (var roundIndex = 1; roundIndex < counts; roundIndex++) {
            if (!countDict.hasOwnProperty(roundIndex)) {
                continue;
            }
            var roundEntries = countDict[roundIndex];
            for (var candidateKey in roundEntries) {
                if (!roundEntries.hasOwnProperty(candidateKey)) {
                    continue;
                }
                var statusLabel = /** @type {CountEntry} */ (roundEntries[candidateKey])["status"];
                if (typeof statusLabel === "string") {
                    var statusLower = statusLabel.toLowerCase();
                    if (statusLower === "excluded" || statusLower === "eliminated") {
                        excludedBeforeFinalRound[String(candidateKey)] = true;
                    }
                }
            }
        }

        var tolerance = 1e-6;
        var nonTransferableTimeline = [];
        var runningNonTransferable = 0;
        var encounteredNonTransferable = false;
        for (var roundNumber = 1; roundNumber <= counts; roundNumber++) {
            var explicitTotal = nonTransferableTotalsByRound.hasOwnProperty(roundNumber) ? nonTransferableTotalsByRound[roundNumber] : null;
            var resolvedTotal = null;
            if (explicitTotal !== null && typeof explicitTotal !== 'undefined' && isFinite(explicitTotal)) {
                runningNonTransferable = explicitTotal;
                encounteredNonTransferable = true;
                nonTransferableResidualsByRound[roundNumber] = 0;
                resolvedTotal = runningNonTransferable;
            } else {
                var outgoingSum = nonTransferableOutgoingByRound.hasOwnProperty(roundNumber) ? /** @type {number} */ (nonTransferableOutgoingByRound[roundNumber]) : 0;
                var incomingSum = nonTransferableIncomingByRound.hasOwnProperty(roundNumber) ? /** @type {number} */ (nonTransferableIncomingByRound[roundNumber]) : 0;
                var residual = outgoingSum - incomingSum;
                if (residual < 0 && Math.abs(residual) <= tolerance) {
                    residual = 0;
                }
                if (residual > tolerance) {
                    runningNonTransferable += residual;
                    encounteredNonTransferable = true;
                    nonTransferableResidualsByRound[roundNumber] = residual;
                } else {
                    nonTransferableResidualsByRound[roundNumber] = 0;
                }
                resolvedTotal = encounteredNonTransferable ? runningNonTransferable : 0;
            }
            if (!encounteredNonTransferable && (!isFinite(resolvedTotal) || resolvedTotal < 0)) {
                resolvedTotal = 0;
            }
            if (!isFinite(resolvedTotal)) {
                resolvedTotal = runningNonTransferable;
            }
            if (!isFinite(resolvedTotal)) {
                resolvedTotal = 0;
            }
            nonTransferableTimeline[roundNumber] = resolvedTotal;
        }

        if (!nonTransferableCandidateId) {
            nonTransferableCandidateId = NON_TRANSFERABLE_CANONICAL;
        }

        if (!candidatesDict.hasOwnProperty(nonTransferableCandidateId)) {
            var nonTransferableColour = VIEWER_COLOURS.nonTransferable;
            candidates.push({
                name: 'Non-transferable',
                id: nonTransferableCandidateId,
                status: '',
                displayStatus: '',
                finalStatus: '',
                party: 'NonTransferable',
                colour: nonTransferableColour,
                fixedPosition: true
            });
            candidatesDict[nonTransferableCandidateId] = {
                name: 'Non-transferable',
                id: nonTransferableCandidateId,
                status: '',
                displayStatus: '',
                finalStatus: '',
                party: 'NonTransferable',
                colour: nonTransferableColour,
                fixedPosition: true,
                electedRound: null,
                excludedRound: null,
                baseOrder: null,
                order: null
            };
        } else {
            var storedNonTransferableMeta = candidatesDict[nonTransferableCandidateId];
            if (storedNonTransferableMeta) {
                storedNonTransferableMeta.fixedPosition = true;
            }
            for (var fixIdx = 0; fixIdx < candidates.length; fixIdx++) {
                if (candidates[fixIdx] && /** @type {CandidateMeta} */ (candidates[fixIdx]).id === nonTransferableCandidateId) {
                    /** @type {CandidateMeta} */ (candidates[fixIdx]).fixedPosition = true;
                    break;
                }
            }
        }

        for (var ensureRound = 1; ensureRound <= counts; ensureRound++) {
            var roundKey = ensureRound;
            if (!countDict.hasOwnProperty(roundKey)) {
                countDict[roundKey] = {};
            }
            var nonTransferableEntry = getCountEntry(countDict, roundKey, nonTransferableCandidateId);
            var totalForRound = nonTransferableTimeline.hasOwnProperty(roundKey) ? /** @type {number} */ (nonTransferableTimeline[roundKey]) : 0;
            if (!isFinite(totalForRound) || totalForRound < 0) {
                totalForRound = 0;
            }
            if (!nonTransferableEntry) {
                /** @type {Record<string, CountEntry>} */ (countDict[roundKey])[nonTransferableCandidateId] = {
                    total: totalForRound,
                    status: '',
                    displayStatus: '',
                    finalStatus: '',
                    order: resolveNonTransferableOrder(),
                    transfers: false
                };
            } else {
                nonTransferableEntry.total = totalForRound;
                if (typeof nonTransferableEntry.status !== 'string') {
                    nonTransferableEntry.status = '';
                }
                if (typeof nonTransferableEntry.displayStatus !== 'string') {
                    nonTransferableEntry.displayStatus = nonTransferableEntry.status;
                }
                if (typeof nonTransferableEntry.finalStatus !== 'string') {
                    nonTransferableEntry.finalStatus = nonTransferableEntry.status;
                }
            }
            if (!transferDict.hasOwnProperty(roundKey)) {
                transferDict[roundKey] = {};
            }
            var residualAmount = nonTransferableResidualsByRound.hasOwnProperty(ensureRound) ? /** @type {number} */ (nonTransferableResidualsByRound[ensureRound]) : 0;
            if (residualAmount > tolerance) {
                /** @type {Record<string, number>} */ (transferDict[roundKey])[nonTransferableCandidateId] = residualAmount;
            } else if (!/** @type {Record<string, number>} */ (transferDict[roundKey]).hasOwnProperty(nonTransferableCandidateId)) {
                /** @type {Record<string, number>} */ (transferDict[roundKey])[nonTransferableCandidateId] = 0;
            }
        }

        previousTotalsByCandidate[nonTransferableCandidateId] = nonTransferableTimeline.hasOwnProperty(counts) ? /** @type {number} */ (nonTransferableTimeline[counts]) : 0;

        var ordered = [];
        var nonTransferableEntries = [];
        for (var idx = 0; idx < candidates.length; idx++) {
            var candidateEntry = /** @type {CandidateMeta} */ (candidates[idx]);
            if (isNonTransferableCandidateId(candidateEntry.id)) {
                nonTransferableEntries.push(candidateEntry);
            } else {
                ordered.push(candidateEntry);
            }
        }
        candidates = ordered.concat(nonTransferableEntries);

        for (var orderedIdx = 0; orderedIdx < candidates.length; orderedIdx++) {
            var candidateMeta = /** @type {CandidateMeta} */ (candidates[orderedIdx]);
            var candidateIdentifier = candidateMeta.id;
            if (candidatesDict.hasOwnProperty(candidateIdentifier)) {
                /** @type {CandidateMeta} */ (candidatesDict[candidateIdentifier]).baseOrder = orderedIdx;
                /** @type {CandidateMeta} */ (candidatesDict[candidateIdentifier]).order = orderedIdx;
            }
            /** @type {CandidateMeta} */ (candidates[orderedIdx]).baseOrder = orderedIdx;
            if (isNonTransferableCandidateId(candidateIdentifier)) {
                nonTransferableBaseOrder = orderedIdx;
            }
        }

        // Scale so the second-longest candidate bar fills voteWidth - 10px
        var scaleVotes = secondMaxTotalVotes > 0 ? secondMaxTotalVotes : maxTotalVotes;
        if (scaleVotes > 0) {
            qFactor = (voteWidth - 10) / scaleVotes;
        } else {
            qFactor = 0;
        }
        if (quotaValue !== null && quotaValue > 0) {
            quotaLinePosition = startLeft + quotaValue * qFactor;
        } else {
            quotaLinePosition = null;
        }

        if (quotaLinePosition !== null) {
            var minQuotaLeft = startLeft;
            var maxQuotaLeft = startLeft + voteWidth;
            if (quotaLinePosition < minQuotaLeft) {
                quotaLinePosition = minQuotaLeft;
            } else if (quotaLinePosition > maxQuotaLeft) {
                quotaLinePosition = maxQuotaLeft;
            }
        }

        if (!seats) {
            var electedCount = 0;
            for (var idx = 0; idx < candidates.length; idx++) {
                if (/** @type {CandidateMeta} */ (candidates[idx]).status === "Elected") {
                    electedCount += 1;
                }
            }
            seats = electedCount;
            $("#seats-span").text(seats ? seats : '');
            $("#theline").css({ top: topMargin + seats * rowHeight - 5 });
        }

        //once we have all the data in the countDict we can now go through each count and order it
        //we do this in order as once a candidate is elected we store their final order in the candidatesDict and reuse it subsquent counts
        //only sorting candidates that are not eliminated or elected

        for (var k = 1; k <= counts; k++) {
            if (countDict.hasOwnProperty(k)) {
                adjustOrder(/** @type {Record<string, CountEntry>} */ (countDict[k]), k);
            }
        }

        // Determine the first round where any candidate has a non-integer vote total
        var firstDecimalRound = Infinity;
        for (var dr = 1; dr <= counts; dr++) {
            if (!countDict.hasOwnProperty(dr)) continue;
            var roundData = countDict[dr];
            for (var cid in roundData) {
                if (roundData.hasOwnProperty(cid)) {
                    var t = /** @type {CountEntry} */ (roundData[cid])["total"];
                    if (isFinite(t) && !isWholeNumber(t)) {
                        firstDecimalRound = dr;
                        break;
                    }
                }
            }
            if (firstDecimalRound < Infinity) break;
        }

        //now we have the data set up we just hook up our links to functions

        $("#pause-replay").off('click');
        $("#step").off('click');
        $("#again").off('click');

        $("#pause-replay").click(function (event) {
            event.preventDefault();
            var btn = $(this);
            if (btn.hasClass("fa-repeat")) {
                replay(1);
            } else if (!isPaused) {
                pause();
            } else {
                resume();
            }
        });

        $("#step").click(function (event) {
            event.preventDefault();
            step();
        });

        $("#again").click(function (event) {
            event.preventDefault();
            again();
        });

        $("#stageNumbers").html("");
        for (i = 1; i < counts + 1; i++) {
            $("#stageNumbers").append("<div class='stageNumber' id='stageNumber-" + i + "'><p>" + i + "</p></div>");
        }


        // bind click events to stage numbers
        $(".stageNumber").off('click');
        $(".stageNumber").click(function (_event) {
            var id = parseInt(/** @type {string} */ ($(this).attr('id')).replace("stageNumber-", ""));
            jumpToStep(id);
        });

        // ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ Auto-fit nameSpace to the longest candidate name ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬
        (function () {
            var measurer = document.createElement('span');
            measurer.style.cssText =
                'position:absolute;visibility:hidden;white-space:nowrap;' +
                'font-size:' + (24.98 * layoutScale) + 'px;font-weight:600;padding-left:8px;border-left:6px solid transparent;';
            document.body.appendChild(measurer);
            var maxMeasured = 0;
            for (var m = 0; m < candidates.length; m++) {
                measurer.textContent = /** @type {CandidateMeta} */ (candidates[m]).name || '';
                var w = measurer.offsetWidth;
                if (w > maxMeasured) maxMeasured = w;
            }
            document.body.removeChild(measurer);

            // Add a small buffer (10px) and cap at 70% of maxWidth
            var fitted = maxMeasured + 10;
            var cap = maxWidth > 0 ? Math.floor(maxWidth * (compactLayout ? 0.45 : fitLayout ? 0.4 : 0.70)) : 300;
            nameSpace = Math.max(Math.round(80 * layoutScale), Math.min(fitted, cap));
            startLeft = leftPadding + nameSpace + pctWidth;
            voteWidth = maxWidth > 0 ? Math.max(maxWidth - leftPadding - nameSpace - pctWidth - rightMargin, 60) : 400;
            postPosition = leftPadding + nameSpace + pctWidth + voteWidth;
        })();

        // Recalculate qFactor so second-longest candidate bar fills voteWidth - 10px
        var scaleVotes2 = fitLayout ? maxTotalVotes : (secondMaxTotalVotes > 0 ? secondMaxTotalVotes : maxTotalVotes);
        if (scaleVotes2 > 0) {
            qFactor = (voteWidth - 10) / scaleVotes2;
        }
        if (quotaValue !== null && quotaValue > 0) {
            quotaLinePosition = startLeft + quotaValue * qFactor;
        }

        // Update dashed line to reach at least to the quota post
        $("#theline").width(Math.max(postPosition, quotaLinePosition || 0));

        // For ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â°Ãƒâ€šÃ‚Â¤14 stages, mark top row for single-line flex layout
        $('.inline-quota').remove();
        var topRow = document.querySelector('.ev-animation-top-row');
        // Up to 15 stages, the stage numbers, pause/play and the quota share one line.
        if (counts <= 15 && !fitLayout) {
            if (topRow) topRow.setAttribute('data-inline-quota', 'true');
            topMargin = 5; // no quota header in animation area
        } else {
            if (topRow) topRow.removeAttribute('data-inline-quota');
        }
        // Re-position the dashed line using the (potentially updated) topMargin
        $("#theline").css({ top: topMargin + seats * rowHeight - 5 });
        firstCount();  //run the first count

        // ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ Store the bounding box so the controller can scale the animation
        //    to fit within the results pane.  Top = 0, Left = 0.
        //    Width  = postPosition + rightMargin (actual content layout extent)
        //    Height = topMargin + (rows ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â 30) + 25 (bar height)
        var bbRows = candidates.length;
        var bbExtraRows = 0;
        bbExtraRows += 1; // Valid vote row
        if (spoiledVotes !== null && spoiledVotes > 0) bbExtraRows += 1;
        bbExtraRows += 1; // Turnout row
        if (didNotVote !== null && didNotVote > 0) bbExtraRows += 3;
        bbExtraRows += 1; // Electorate row
        // The fitted layout keeps its text inside maxWidth, so it needs no allowance for it.
        var contentWidth = postPosition + rightMargin + (fitLayout ? 0 : 380);
        // After firstCount, measure the actual scrollWidth which includes
        // absolutely positioned children that may extend beyond the container
        var actualScroll = document.getElementById('animation');
        if (actualScroll && actualScroll.scrollWidth > contentWidth) {
            contentWidth = actualScroll.scrollWidth;
        }
        // Also measure the actual right edge of all .votes elements, whose text
        // overflows (overflow:visible) past the bar width and past postPosition
        var allVoteDivs = actualScroll ? actualScroll.querySelectorAll('.votes') : [];
        for (var vi = 0; vi < allVoteDivs.length; vi++) {
            var vRight = /** @type {HTMLElement} */ (allVoteDivs[vi]).offsetLeft + /** @type {HTMLElement} */ (allVoteDivs[vi]).scrollWidth;
            if (vRight > contentWidth) contentWidth = vRight;
        }
        if (!fitLayout) contentWidth += 40; // right-edge safety margin to prevent clipping at pane boundary
        $('#animation').data('boundingBox', {
            width: contentWidth,
            height: topMargin + ((bbRows + bbExtraRows) * rowHeight) - (rowHeight - barHeight)
        });
        // Set width so all absolutely-positioned text (status, transfer rects) is visible
        $('#animation').width(contentWidth);
        $('#animation').css('padding-right', fitLayout ? '0' : '40px');

        var countNumber = 2;  //global loop variable
        var isPaused = false;
        setPauseReplayIcon("pause");
        // set the advance count function to run in a loop
        loop = window.setInterval(advanceCount, 4000 * speed);
    } else {
        //if we didn't load a constituency var then we have no data yet
        $("#quota").text("There is no data up for this constituency at present. Once we receive and add it, it will display here.");
        $("#stageNumbers").html("");
    }

    // Declared here, at the function's own level, since 5 Dec 2026 (w41-r7-stv): they were inside the
    // if (constituency) { } above, and the functions below (firstCount, advanceCount and the rest) call
    // them. That worked only as a sloppy-mode script, where a function declared in a block is also
    // bound in the enclosing function; in strict code (and to the type check) it is not. Nothing calls
    // them when there is no constituency, so declaring them here changes nothing that runs.
    /** @param {unknown} value @returns {number | null} */
    function safeNumber(value) {
        if (value === null || typeof value === 'undefined') {
            return null;
        }
        var parsed = parseFloat(value);
        return isNaN(parsed) ? null : parsed;
    }

    /** @param {string} candidateId */
    function isNonTransferableCandidateId(candidateId) {
        var canonical = canonicalCandidateIdentifier(candidateId);
        if (canonicalMatchesNonTransferable(canonical)) {
            return true;
        }
        if (typeof candidatesDict !== 'object' || candidatesDict === null) {
            return false;
        }
        if (candidateId && candidatesDict.hasOwnProperty(candidateId)) {
            var stored = candidatesDict[candidateId];
            if (stored) {
                var storedCanonical = canonicalCandidateIdentifier(stored.id || candidateId);
                if (canonicalMatchesNonTransferable(storedCanonical)) {
                    return true;
                }
                if (typeof stored.name === 'string' && canonicalMatchesNonTransferable(canonicalCandidateIdentifier(stored.name))) {
                    return true;
                }
                if (typeof stored.party === 'string' && canonicalMatchesNonTransferable(canonicalCandidateIdentifier(stored.party))) {
                    return true;
                }
            }
        }
        if (typeof candidateId === 'string') {
            var fallbackCanonical = canonicalCandidateIdentifier(candidateId);
            if (canonicalMatchesNonTransferable(fallbackCanonical)) {
                return true;
            }
        }
        return false;
    }

    function resolveNonTransferableOrder() {
        if (typeof nonTransferableBaseOrder === 'number' && isFinite(nonTransferableBaseOrder)) {
            return nonTransferableBaseOrder;
        }
        if (candidates && candidates.length) {
            return candidates.length - 1;
        }
        return 0;
    }

    /** @param {CandidateMeta | undefined} candidateMeta */
    function ensureRoundMetadata(candidateMeta) {
        if (!candidateMeta) {
            return;
        }
        if (!candidateMeta.hasOwnProperty('electedRound')) {
            candidateMeta.electedRound = null;
        }
        if (!candidateMeta.hasOwnProperty('excludedRound')) {
            candidateMeta.excludedRound = null;
        }
    }

    /** @param {unknown} status */
    function normaliseStatusLabel(status) {
        if (typeof status !== 'string') {
            return 'continuing';
        }
        var lowered = status.toLowerCase();
        if (lowered.indexOf('not elect') !== -1 || lowered.indexOf('not-elect') !== -1) {
            return 'not_elected';
        }
        if (lowered.indexOf('elect') !== -1) {
            return 'elected';
        }
        if (lowered.indexOf('exclud') !== -1 || lowered.indexOf('eliminated') !== -1) {
            return 'excluded';
        }
        return 'continuing';
    }

    /** @param {string} candidateId @param {unknown} statusLabel @param {number | string} roundNumber */
    function recordStatusRound(candidateId, statusLabel, roundNumber) {
        if (!candidateId || !candidatesDict.hasOwnProperty(candidateId)) {
            return;
        }
        var candidateMeta = /** @type {CandidateMeta} */ (candidatesDict[candidateId]);
        ensureRoundMetadata(candidateMeta);
        var numericRound = parseInt(roundNumber, 10);
        if (!isFinite(numericRound) || numericRound <= 0) {
            return;
        }
        var statusCategory = normaliseStatusLabel(statusLabel);
        if (statusCategory === 'elected') {
            if (typeof candidateMeta.electedRound !== 'number' || candidateMeta.electedRound > numericRound) {
                candidateMeta.electedRound = numericRound;
            }
        } else if (statusCategory === 'excluded') {
            if (typeof candidateMeta.excludedRound !== 'number' || candidateMeta.excludedRound > numericRound) {
                candidateMeta.excludedRound = numericRound;
            }
        }
    }

    /** @param {string} candidateId @param {string} statusCategory */
    function getRecordedRound(candidateId, statusCategory) {
        if (!candidateId || !candidatesDict.hasOwnProperty(candidateId)) {
            return null;
        }
        var candidateMeta = /** @type {CandidateMeta} */ (candidatesDict[candidateId]);
        ensureRoundMetadata(candidateMeta);
        if (statusCategory === 'elected') {
            return (typeof candidateMeta.electedRound === 'number') ? candidateMeta.electedRound : null;
        }
        if (statusCategory === 'excluded') {
            return (typeof candidateMeta.excludedRound === 'number') ? candidateMeta.excludedRound : null;
        }
        return null;
    }

    /** @param {Record<string, number>} target @param {string} key @param {number} amount */
    function addPositiveTransfer(target, key, amount) {
        if (!target.hasOwnProperty(key)) {
            target[key] = amount;
        } else {
            /** @type {number} */ (target[key]) += amount;
        }
    }

    function clearFinalStatusTimer() {
        if (finalStatusUpdateTimer !== null) {
            window.clearTimeout(finalStatusUpdateTimer);
            for (var idx = activeFinalStatusTimers.length - 1; idx >= 0; idx--) {
                if (activeFinalStatusTimers[idx] === finalStatusUpdateTimer) {
                    activeFinalStatusTimers.splice(idx, 1);
                }
            }
            finalStatusUpdateTimer = null;
        }
    }

    /** @param {number} roundNumber */
    function requestFinalStatusUpdate(roundNumber) {
        if (roundNumber !== counts) {
            return;
        }
        clearFinalStatusTimer();
        var timerHandle = window.setTimeout(function () {
            if (isPaused || !running) {
                return;
            }
            updateFinalRoundStatuses(roundNumber);
            for (var idx = activeFinalStatusTimers.length - 1; idx >= 0; idx--) {
                if (activeFinalStatusTimers[idx] === timerHandle) {
                    activeFinalStatusTimers.splice(idx, 1);
                }
            }
            if (finalStatusUpdateTimer === timerHandle) {
                finalStatusUpdateTimer = null;
            }
        }, 20);
        finalStatusUpdateTimer = timerHandle;
        activeFinalStatusTimers.push(timerHandle);
    }

    /** @param {number} roundNumber */
    function handleFinalSliceCompletion(roundNumber) {
        if (roundNumber !== counts) {
            return;
        }
        finalRoundSliceCounter = Math.max(0, finalRoundSliceCounter - 1);
        if (finalRoundSliceCounter === 0) {
            requestFinalStatusUpdate(roundNumber);
        }
    }

    /** @param {number} roundNumber @param {string} candidateId @param {number | string} transferAmount */
    function prepareRecipientBar(roundNumber, candidateId, transferAmount) {
        var numericTransfer = transferAmount;
        if (typeof numericTransfer !== 'number') {
            numericTransfer = parseFloat(numericTransfer);
        }
        if (!isFinite(numericTransfer)) {
            numericTransfer = 0;
        }
        var previousEntry = getCountEntry(countDict, roundNumber - 1, candidateId);
        var currentEntry = getCountEntry(countDict, roundNumber, candidateId);
        var previousTotal = previousEntry && isFinite(previousEntry["total"]) ? previousEntry["total"] : 0;
        var inferredFinal = previousTotal + Math.max(numericTransfer, 0);
        var currentTotal = currentEntry && isFinite(currentEntry["total"]) ? currentEntry["total"] : inferredFinal;
        if (!isFinite(currentTotal)) {
            currentTotal = inferredFinal;
        }
        var finalTotal = Math.max(currentTotal, inferredFinal, 0);
        if (!isFinite(finalTotal)) {
            finalTotal = 0;
        }
        var statusText = getDisplayStatus(currentEntry);
        if (!statusText) {
            statusText = getDisplayStatus(previousEntry);
        }
        var finalStatusValue = getFinalStatus(currentEntry);
        var displayText = buildTransferDisplayText(previousTotal, finalTotal, statusText, maxVoteFormatWidth, maxDeltaFormatWidth, countNumber >= firstDecimalRound);
        var orderValue = 0;
        if (currentEntry && isFinite(currentEntry["order"])) {
            orderValue = currentEntry["order"];
        } else if (previousEntry && isFinite(previousEntry["order"])) {
            orderValue = previousEntry["order"];
        }
        var startOrder = 0;
        if (previousEntry && isFinite(previousEntry["order"])) {
            startOrder = previousEntry["order"];
        } else if (candidatesDict.hasOwnProperty(candidateId)) {
            var candidateInfo = candidatesDict[candidateId];
            if (candidateInfo && isFinite(candidateInfo.order)) {
                startOrder = /** @type {number} */ (candidateInfo.order);
            } else if (candidateInfo && isFinite(candidateInfo.baseOrder)) {
                startOrder = /** @type {number} */ (candidateInfo.baseOrder);
            }
        } else if (currentEntry && isFinite(currentEntry["order"])) {
            startOrder = currentEntry["order"];
        }
        if (isNonTransferableCandidateId(candidateId)) {
            var fixedOrder = resolveNonTransferableOrder();
            orderValue = fixedOrder;
            startOrder = fixedOrder;
        }
        var bar = $("#candidate" + candidateId);
        bar.stop(true, false);
        var geometry = computeRecipientSliceGeometry(previousTotal, numericTransfer, finalTotal, qFactor);
        if (bar.length) {
            if (isFinite(geometry.previousWidth)) {
                bar.width(geometry.previousWidth);
            } else {
                bar.width(Math.max(previousTotal, 0) * qFactor);
            }
        }
        bar.data('pendingTransferRound', roundNumber);
        bar.data('pendingTransfer', {
            finalTotal: finalTotal,
            displayText: displayText,
            startOrder: startOrder,
            targetOrder: orderValue,
            geometry: geometry
        });
        return {
            previousTotal: previousTotal,
            finalTotal: finalTotal,
            statusText: statusText,
            finalStatus: finalStatusValue,
            textValue: displayText,
            targetOrder: orderValue,
            startOrder: startOrder,
            geometry: geometry
        };
    }

    /** @param {number} roundNumber */
    function updateFinalRoundStatuses(roundNumber) {
        if (!roundNumber || !countDict.hasOwnProperty(roundNumber)) {
            return;
        }
        var finalRoundData = countDict[roundNumber];
        if (!finalRoundData) {
            return;
        }
        for (var idx = 0; idx < candidates.length; idx++) {
            var candidateInfo = candidates[idx];
            if (!candidateInfo) {
                continue;
            }
            var candidateId = candidateInfo.id;
            if (isNonTransferableCandidateId(candidateId)) {
                continue;
            }
            if (!finalRoundData.hasOwnProperty(candidateId)) {
                continue;
            }
            var entry = finalRoundData[candidateId];
            if (!entry) {
                continue;
            }
            var excludedKey = String(candidateId);
            if (excludedBeforeFinalRound.hasOwnProperty(excludedKey) && excludedBeforeFinalRound[excludedKey]) {
                continue;
            }
            if (entry.transfers) {
                continue;
            }
            var finalOrder = 0;
            if (isFinite(entry.order)) {
                finalOrder = entry.order;
            } else if (candidatesDict.hasOwnProperty(candidateId) && isFinite(/** @type {CandidateMeta} */ (candidatesDict[candidateId]).order)) {
                finalOrder = /** @type {number} */ (/** @type {CandidateMeta} */ (candidatesDict[candidateId]).order);
            } else if (isFinite(candidateInfo.baseOrder)) {
                finalOrder = /** @type {number} */ (candidateInfo.baseOrder);
            }
            var statusText;
            if (seats && seats > 0 && finalOrder < seats) {
                statusText = "Elected";
            } else {
                statusText = "Not Elected";
            }
            entry.status = statusText;
            entry.displayStatus = statusText;
            entry.finalStatus = statusText;
            if (candidatesDict.hasOwnProperty(candidateId)) {
                /** @type {CandidateMeta} */ (candidatesDict[candidateId]).status = statusText;
                /** @type {CandidateMeta} */ (candidatesDict[candidateId]).displayStatus = statusText;
                /** @type {CandidateMeta} */ (candidatesDict[candidateId]).finalStatus = statusText;
            }
            recordStatusRound(candidateId, statusText, roundNumber);
            var previousEntry = getCountEntry(countDict, roundNumber - 1, candidateId);
            var currentTotal = entry && isFinite(entry.total) ? entry.total : 0;
            var previousTotal = previousEntry && isFinite(previousEntry["total"]) ? previousEntry["total"] : currentTotal;
            var displayText = buildTransferDisplayText(previousTotal, currentTotal, statusText, maxVoteFormatWidth, maxDeltaFormatWidth, roundNumber >= firstDecimalRound);
            var bar = $("#candidate" + candidateId);
            if (bar.length) {
                bar.width(currentTotal * qFactor);
                bar.html(displayText);
            }
        }
        if (countDict.hasOwnProperty(roundNumber)) {
            adjustOrder(/** @type {Record<string, CountEntry>} */ (countDict[roundNumber]), roundNumber);
            finalizeCandidateReorder(roundNumber);
        }
    }

    /** @param {{ startOrder: number } | null | undefined} progressInfo @param {CountEntry | null | undefined} previousEntry @param {string} candidateId @param {CountEntry | null | undefined} currentEntry @returns {number} */
    function resolveStartOrder(progressInfo, previousEntry, candidateId, currentEntry) {
        if (progressInfo && isFinite(progressInfo.startOrder)) {
            return progressInfo.startOrder;
        }
        if (isNonTransferableCandidateId(candidateId)) {
            return resolveNonTransferableOrder();
        }
        if (previousEntry && isFinite(previousEntry["order"])) {
            return previousEntry["order"];
        }
        if (candidatesDict.hasOwnProperty(candidateId)) {
            var stored = candidatesDict[candidateId];
            if (stored) {
                if (isFinite(stored.order)) {
                    return /** @type {number} */ (stored.order);
                }
                if (isFinite(stored.baseOrder)) {
                    return /** @type {number} */ (stored.baseOrder);
                }
            }
        }
        if (currentEntry && isFinite(currentEntry["order"])) {
            return currentEntry["order"];
        }
        return 0;
    }

    /** @param {string} [mode] */
    function setPauseReplayIcon(mode) {
        var btn = $("#pause-replay");
        btn.removeClass("fa-play fa-pause fa-repeat");
        if (mode === "repeat") {
            btn.addClass("fa-repeat");
        } else if (mode === "play") {
            btn.addClass("fa-play");
        } else {
            btn.addClass("fa-pause");
        }
        btn.attr("data-mode", mode || "pause");
    }

    //the magic, simple enough, append some divs and animate their width's to final position
    //then animate their top to final position and move the name div at the same time

    // Helper: format percentage text for the pct column, padded for digit alignment
    // Defined in parent scope so playStep, advanceCount, etc. can all access it
    /** @param {number} total @param {number | null} denominator */
    function formatPct(total, denominator) {
        if (!denominator || denominator <= 0 || !isFinite(total)) return '';
        var s = (total / denominator * 100).toFixed(2) + '%';
        // Pad to 7 chars (width of '100.00%') with leading NBSP for digit alignment
        while (s.length < 7) s = '\u00a0' + s;
        return s;
    }

    function firstCount() {
        // Calculate extra rows for static bars and summary rows below candidates
        var extraRows = 0;
        extraRows += 1; // Valid vote row
        if (spoiledVotes !== null && spoiledVotes > 0) extraRows += 1;
        extraRows += 1; // Turnout row
        if (didNotVote !== null && didNotVote > 0) extraRows += 3;
        extraRows += 1; // Electorate row
        var totalAnimHeight = topMargin + (candidates.length + extraRows) * rowHeight - (rowHeight - barHeight);

        $("#animation").height(totalAnimHeight);
        // Height: stop at the last real candidate (exclude Non-transferable)
        var realCandidateCount = 0;
        for (var rc = 0; rc < candidates.length; rc++) {
            if (!isNonTransferableCandidateId(/** @type {CandidateMeta} */ (candidates[rc]).id)) realCandidateCount++;
        }
        $("#thepost").height(realCandidateCount * rowHeight);
        $("#thepost").css("top", topMargin + "px"); // align top with first candidate row
        if (quotaLinePosition !== null) {
            $("#thepost").show();
            $("#thepost").css("left", quotaLinePosition); // set position of quota threshold
        } else {
            $("#thepost").hide();
        }

        // ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ Quota header label ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬
        $('#quota-header-label, #quota-bracket').remove(); // remove any existing
        if (quotaValue !== null && quotaValue > 0 && quotaLinePosition !== null) {
            var quotaHeaderText = '<span style="font-family:Inter,sans-serif;">Quota </span>' + formatVoteNumber(quotaValue);
            if (counts <= 15 && !fitLayout) {
                // Append to menuBar so it's on the same visual line as stage buttons
                var quotaHeader = $('<div id="quota-header-label" style="' +
                    'position:absolute;top:50%;left:' + quotaLinePosition + 'px;' +
                    'transform:translate(-100%,-50%);z-index:4;' +
                    'color:#fff;font-weight:bold;font-size:24.98px;' +
                    'font-family:Source Code Pro,monospace;font-feature-settings:zero;' +
                    'text-shadow:3px 3px 0 #000,-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000;' +
                    '-webkit-text-stroke:3px #000;paint-order:stroke fill;' +
                    'white-space:nowrap;pointer-events:none;' +
                    '">' + quotaHeaderText + '</div>');
                quotaHeader.appendTo('.ev-animation-top-row');
                // Right-aligned on the quota line, the label can reach back over a long run of
                // stage numbers; it then sits just after the last number instead. Offsets, not
                // client rects: the pane may be scaled to fit.
                var numbersEl = document.getElementById('stageNumbers');
                if (numbersEl && quotaHeader[0]) {
                    var numbersRight = numbersEl.offsetLeft + numbersEl.offsetWidth;
                    var labelWidth = quotaHeader[0].offsetWidth;
                    if (quotaLinePosition - labelWidth < numbersRight + 15) {
                        quotaHeader.css('left', (numbersRight + 15 + labelWidth) + 'px');
                    }
                }
            } else {
                // For >14 stages, position inside #animation above first candidate row
                var quotaHeader = $('<div id="quota-header-label" style="' +
                    'position:absolute;top:5px;left:' + quotaLinePosition + 'px;' +
                    'transform:translateX(-100%);z-index:4;' +
                    'color:#fff;font-weight:bold;font-size:' + (24.98 * layoutScale) + 'px;' +
                    'font-family:Source Code Pro,monospace;font-feature-settings:zero;' +
                    'text-shadow:3px 3px 0 #000,-2px -2px 0 #000,2px -2px 0 #000,-2px 2px 0 #000,2px 2px 0 #000;' +
                    'white-space:nowrap;pointer-events:none;' +
                    '">' + quotaHeaderText + '</div>');
                quotaHeader.appendTo('#animation');
                // Bracket line showing quota width
                var bracketWidth = quotaLinePosition - startLeft;
                if (bracketWidth > 0 && (counts > 15 || fitLayout)) {
                    var bracket = $('<div id="quota-bracket" style="' +
                        'position:absolute;top:' + Math.round(37 * layoutScale) + 'px;left:' + startLeft + 'px;' +
                        'width:' + bracketWidth + 'px;height:0;' +
                        'border-top:2px solid #fff;border-left:2px solid #fff;border-right:2px solid #fff;' +
                        'pointer-events:none;' +
                        '"></div>');
                    bracket.appendTo('#animation');
                }
            }
        }

        $(".stageNumber").removeClass("completed");
        $(".stageNumber").removeClass("active");
        $("#stageNumber-1").addClass("active");
        //setActiveMarker(1);
        resetDeferredElectionStatusesForRound(1);

        // Helper: create a percentage div for a given candidate/row
        /** @param {string} id @param {number} top @param {number} total @param {number | null} denominator */
        function createPctDiv(id, top, total, denominator) {
            var pctText = formatPct(total, denominator);
            var pctDiv = $('<div id="pct' + id + '" class="pctLabel" style="' +
                'top:' + top + 'px;left:' + (leftPadding + nameSpace) + 'px;' +
                'width:' + pctWidth + 'px;' +
                '">' + pctText + '</div>');
            pctDiv.appendTo('#animation');
            return pctDiv;
        }

        for (var j = 0; j < candidates.length; j++) {
            var labelClasses = 'candidateLabel';
            if (/** @type {CandidateMeta} */ (candidates[j])["party"]) {
                labelClasses += ' ' + /** @type {CandidateMeta} */ (candidates[j])["party"] + '_label';
            }
            var label = $('<div id="cname' + /** @type {CandidateMeta} */ (candidates[j]).id + '" class="' + labelClasses + '" style="top:' + (topMargin + (j * rowHeight)) + 'px;left:' + leftPadding + 'px;width:' + nameSpace + 'px;">' + /** @type {CandidateMeta} */ (candidates[j])["name"] + '</div>');
            label.appendTo("#animation");
            decorateLabel(label, /** @type {CandidateMeta} */ (candidates[j]).colour);

            var vote = $('<div data-candidate="' + /** @type {CandidateMeta} */ (candidates[j]).id + '" id="candidate' + /** @type {CandidateMeta} */ (candidates[j]).id + '" class="votes" style="top:' + (topMargin + (j * rowHeight)) + 'px;left:' + startLeft + 'px;"></div>');
            vote.appendTo("#animation");
            applyVoteColour(vote, /** @type {CandidateMeta} */ (candidates[j]).colour);
            var initialEntry = getCountEntry(countDict, 1, /** @type {CandidateMeta} */ (candidates[j]).id);
            var initialTotal = initialEntry ? initialEntry["total"] : 0;
            var initialStatus = getDisplayStatus(initialEntry);
            var initialOrder = initialEntry ? initialEntry["order"] : j;
            if (isNonTransferableCandidateId(/** @type {CandidateMeta} */ (candidates[j]).id)) {
                initialOrder = resolveNonTransferableOrder();
            }

            // Create percentage div (uses validPoll as denominator for candidates)
            createPctDiv(/** @type {CandidateMeta} */ (candidates[j]).id, topMargin + (j * rowHeight), initialTotal, validPoll);

            var initialText = buildTransferDisplayText(0, initialTotal, initialStatus, maxVoteFormatWidth, maxDeltaFormatWidth, 1 >= firstDecimalRound);
            vote.animate({ width: initialTotal * qFactor }, 1500 * speed).html(initialText)
                .animate({ top: topMargin + (initialOrder * rowHeight) }, {
                    duration: 500 * speed,
                    start: function () {
                        var candidateId = /** @type {string} */ ($(this).data('candidate'));
                        var entry = getCountEntry(countDict, 1, candidateId);
                        var order = entry ? entry["order"] : 0;
                        if (isNonTransferableCandidateId(candidateId)) {
                            order = resolveNonTransferableOrder();
                        }
                        $("#cname" + candidateId)
                            .animate({ top: topMargin + (order * rowHeight) }, 500 * speed);
                        // Animate percentage div to match
                        $("#pct" + candidateId)
                            .animate({ top: topMargin + (order * rowHeight) }, 500 * speed);
                        if (!running) {
                            $(".active").addClass("completed");
                            $(".stageNumber").removeClass("active");
                        }
                    }
                });
            // Update percentage after bar width animation settles
            (function (cid, entry) {
                var total = entry ? entry["total"] : 0;
                window.setTimeout(function () {
                    $("#pct" + cid).text(formatPct(total, validPoll));
                }, (1500 * speed) + 50);
            })(/** @type {CandidateMeta} */ (candidates[j]).id, initialEntry);
        }

        // ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ Static summary rows: Valid vote, Spoiled, Turnout, Did Not Vote, Electorate ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬
        var staticBarRow = candidates.length; // row index after all candidates
        $('.static-info-bar, .static-info-label, .static-pct-label, .static-text-label, .static-hr').remove();


        // --- Horizontal rule before Valid vote ---
        var hrVvTop = topMargin + (staticBarRow * rowHeight) - 5;
        $('<div class="static-hr" style="position:absolute;top:' + hrVvTop + 'px;left:' + leftPadding + 'px;width:' + (postPosition - leftPadding) + 'px;height:0;border-top:2px solid #000;pointer-events:none;"></div>').appendTo('#animation');

        // --- Valid vote row (no bar) ---
        if (validPoll !== null && validPoll > 0) {
            var vvTop = topMargin + (staticBarRow * rowHeight);
            var vvPct = formatPct(validPoll, totalPoll);
            var vvLabel = $('<div class="candidateLabel static-info-label" style="' +
                'top:' + vvTop + 'px;left:' + leftPadding + 'px;width:' + nameSpace + 'px;' +
                'padding-left:14px;' +
                '">= Valid vote</div>');
            vvLabel.appendTo('#animation');
            // Percentage in pct column
            var vvPctDiv = $('<div class="pctLabel static-pct-label" style="' +
                'top:' + vvTop + 'px;left:' + (leftPadding + nameSpace) + 'px;' +
                'width:' + pctWidth + 'px;' +
                '">' + vvPct + '</div>');
            vvPctDiv.appendTo('#animation');
            // Vote number (aligned like candidate numbers, using .votes class for consistent styling)
            var vvText = $('<div class="votes static-text-label" style="' +
                'top:' + vvTop + 'px;left:' + startLeft + 'px;' +
                'background:none !important;color:#fff;' +
                '"></div>');
            vvText.html(buildTransferDisplayText(0, validPoll, null, maxVoteFormatWidth, maxDeltaFormatWidth, firstDecimalRound < Infinity));
            vvText.appendTo('#animation');
            staticBarRow += 1;
        }



        // --- Spoiled row (with bar) ---
        if (spoiledVotes !== null && spoiledVotes > 0) {
            var spoiledTop = topMargin + (staticBarRow * rowHeight);
            var spoiledWidth = spoiledVotes * qFactor;
            var spoiledPct = formatPct(spoiledVotes, totalPoll);
            var spoiledLabel = $('<div class="candidateLabel static-info-label" style="' +
                'top:' + spoiledTop + 'px;left:' + leftPadding + 'px;width:' + nameSpace + 'px;' +
                '">Spoiled</div>');
            spoiledLabel.appendTo('#animation');
            decorateLabel(spoiledLabel, VIEWER_COLOURS.spoiledLabel);
            // Percentage in pct column
            var spoiledPctDiv = $('<div class="pctLabel static-pct-label" style="' +
                'top:' + spoiledTop + 'px;left:' + (leftPadding + nameSpace) + 'px;' +
                'width:' + pctWidth + 'px;' +
                '">' + spoiledPct + '</div>');
            spoiledPctDiv.appendTo('#animation');
            var spoiledBar = $('<div class="votes static-info-bar" style="' +
                'top:' + spoiledTop + 'px;left:' + startLeft + 'px;' +
                'width:' + spoiledWidth + 'px;background:#000;' +
                '"></div>');
            spoiledBar.html(buildTransferDisplayText(0, spoiledVotes, null, maxVoteFormatWidth, maxDeltaFormatWidth, firstDecimalRound < Infinity));
            spoiledBar.appendTo('#animation');
            staticBarRow += 1;
        }

        // --- Horizontal rule before Turnout ---
        var hrToTop = topMargin + (staticBarRow * rowHeight) - 5;
        $('<div class="static-hr" style="position:absolute;top:' + hrToTop + 'px;left:' + leftPadding + 'px;width:' + (postPosition - leftPadding) + 'px;height:0;border-top:2px solid #000;pointer-events:none;"></div>').appendTo('#animation');


        // --- Turnout row (no bar) ---
        if (totalPoll !== null && totalPoll > 0) {
            var toTop = topMargin + (staticBarRow * rowHeight);
            var toPct = formatPct(totalPoll, totalElectorate);
            var toLabel = $('<div class="candidateLabel static-info-label" style="' +
                'top:' + toTop + 'px;left:' + leftPadding + 'px;width:' + nameSpace + 'px;' +
                'padding-left:14px;' +
                '">= Turnout</div>');
            toLabel.appendTo('#animation');
            var toPctDiv = $('<div class="pctLabel static-pct-label" style="' +
                'top:' + toTop + 'px;left:' + (leftPadding + nameSpace) + 'px;' +
                'width:' + pctWidth + 'px;' +
                '">' + toPct + '</div>');
            toPctDiv.appendTo('#animation');
            var toText = $('<div class="votes static-text-label" style="' +
                'top:' + toTop + 'px;left:' + startLeft + 'px;' +
                'background:none !important;color:#fff;' +
                '"></div>');
            toText.html(buildTransferDisplayText(0, totalPoll, null, maxVoteFormatWidth, maxDeltaFormatWidth, firstDecimalRound < Infinity));
            toText.appendTo('#animation');
            staticBarRow += 1;
        }


        // --- Did Not Vote row (3ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â height, ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ width) ---
        if (didNotVote !== null && didNotVote > 0) {
            var dnvTop = topMargin + (staticBarRow * rowHeight);
            var dnvWidth = (didNotVote * qFactor) / 3;
            // Fitted, the bar stops at the bars' edge rather than run past the pane.
            if (fitLayout) dnvWidth = Math.min(dnvWidth, Math.max(0, postPosition - startLeft));
            var dnvHeight = 3 * barHeight;
            var dnvLabel = $('<div class="candidateLabel static-info-label" style="' +
                'top:' + dnvTop + 'px;left:' + leftPadding + 'px;width:' + nameSpace + 'px;' +
                'line-height:' + dnvHeight + 'px;height:' + dnvHeight + 'px;' +
                '">No vote</div>');
            dnvLabel.appendTo('#animation');
            decorateLabel(dnvLabel, VIEWER_COLOURS.noVoteLabel);
            var dnvPct = formatPct(didNotVote, totalElectorate);
            var dnvPctDiv = $('<div class="pctLabel static-pct-label" style="' +
                'top:' + dnvTop + 'px;left:' + (leftPadding + nameSpace) + 'px;' +
                'width:' + pctWidth + 'px;height:' + dnvHeight + 'px;line-height:' + dnvHeight + 'px;' +
                '">' + dnvPct + '</div>');
            dnvPctDiv.appendTo('#animation');
            var dnvBar = $('<div class="votes static-info-bar" style="' +
                'top:' + dnvTop + 'px;left:' + startLeft + 'px;' +
                'width:' + dnvWidth + 'px;height:' + dnvHeight + 'px;' +
                'background:' + VIEWER_COLOURS.noVoteBar + ';' +
                'box-sizing:border-box;' +
                'line-height:' + dnvHeight + 'px;' +
                'overflow:visible;' +
                '"></div>');
            dnvBar.appendTo('#animation');
            var dnvText = $('<div class="votes static-text-label" style="' +
                'top:' + dnvTop + 'px;left:' + startLeft + 'px;' +
                'background:none !important;color:#fff;' +
                'height:' + dnvHeight + 'px;line-height:' + dnvHeight + 'px;' +
                '"></div>');
            dnvText.html(buildTransferDisplayText(0, didNotVote, null, maxVoteFormatWidth, maxDeltaFormatWidth, firstDecimalRound < Infinity));
            dnvText.appendTo('#animation');
            staticBarRow += 3;
        }

        // --- Horizontal rule before Electorate ---
        var hrElTop = topMargin + (staticBarRow * rowHeight) - 5;
        $('<div class="static-hr" style="position:absolute;top:' + hrElTop + 'px;left:' + leftPadding + 'px;width:' + (postPosition - leftPadding) + 'px;height:0;border-top:2px solid #000;pointer-events:none;"></div>').appendTo('#animation');

        // --- Electorate row (no bar) ---
        if (totalElectorate !== null && totalElectorate > 0) {
            var elTop = topMargin + (staticBarRow * rowHeight);
            var elLabel = $('<div class="candidateLabel static-info-label" style="' +
                'top:' + elTop + 'px;left:' + leftPadding + 'px;width:' + nameSpace + 'px;' +
                'padding-left:14px;' +
                '">= Electorate</div>');
            elLabel.appendTo('#animation');
            var elPctDiv = $('<div class="pctLabel static-pct-label" style="' +
                'top:' + elTop + 'px;left:' + (leftPadding + nameSpace) + 'px;' +
                'width:' + pctWidth + 'px;' +
                '">' + formatPct(totalElectorate, totalElectorate) + '</div>');
            elPctDiv.appendTo('#animation');
            var elText = $('<div class="votes static-text-label" style="' +
                'top:' + elTop + 'px;left:' + startLeft + 'px;' +
                'background:none !important;color:#fff;' +
                '"></div>');
            elText.html(buildTransferDisplayText(0, totalElectorate, null, maxVoteFormatWidth, maxDeltaFormatWidth, firstDecimalRound < Infinity));
            elText.appendTo('#animation');
        }

        window.setTimeout(function () {
            if (isPaused || !running) {
                return;
            }
            applyDeferredElectionStatuses(1);
        }, (1500 * speed) + (500 * speed) + 50);
    }

    //find the first candidate who is transferring, all transfers from the round start from here
    //append some divs with width relative to transfer number, animate them to their candidates current order
    //then animate them accross to end of candidates vote pile, when complete remove the new div and update the candidates div width
    //finally run the reorder animation
    function advanceCount() {
        var transfered = false;
        if (countNumber in countDict) {
            earlyStage = true;
            var i = countNumber;
            var isLastCount = (i === counts);
            if (isLastCount) {
                finalRoundSliceCounter = 0;
                clearFinalStatusTimer();
            }
            resetDeferredElectionStatusesForRound(i);
            setActiveMarker(countNumber);
            $("#count-span").text(countNumber);
            updateCounter(countNumber);
            var combinedTransfers = /** @type {Record<string, number>} */ ({});
            var totalRecipientTransfer = 0;
            pendingTransferSlices = 0;
            delete completedReorderRounds[i];
            var previousRoundIndex = i - 1;
            var longestPreviousBarWidth = 0;
            var secondLongestPreviousBarWidth = 0;
            if (previousRoundIndex >= 1) {
                for (var candidateIdx = 0; candidateIdx < candidates.length; candidateIdx++) {
                    var candidateInfo = candidates[candidateIdx];
                    if (!candidateInfo) {
                        continue;
                    }
                    var candidateKey = candidateInfo.id;
                    var priorEntry = getCountEntry(countDict, previousRoundIndex, candidateKey);
                    var priorTotal = priorEntry && isFinite(priorEntry["total"]) ? priorEntry["total"] : 0;
                    var candidateWidth = Math.max(priorTotal, 0) * qFactor;
                    if (candidateWidth > longestPreviousBarWidth) {
                        secondLongestPreviousBarWidth = longestPreviousBarWidth;
                        longestPreviousBarWidth = candidateWidth;
                    } else if (candidateWidth > secondLongestPreviousBarWidth) {
                        secondLongestPreviousBarWidth = candidateWidth;
                    }
                }
            }
            var transferHoldingLeft = Math.max(startLeft + secondLongestPreviousBarWidth + 10, postPosition + 20);
            /** @param {Record<string, number> | undefined} source */
            function collectTransfers(source) {
                for (var key in source) {
                    if (!source.hasOwnProperty(key)) {
                        continue;
                    }
                    var rawValue = source[key];
                    var numericValue = typeof rawValue === 'number' ? rawValue : parseFloat(rawValue);
                    if (!isFinite(numericValue) || numericValue <= 0) {
                        continue;
                    }
                    addPositiveTransfer(combinedTransfers, key, numericValue);
                }
            }
            var transferSources = [];
            if (transferDict.hasOwnProperty(i)) {
                transferSources.push(i);
            }
            if (!transferSources.length && i > 1 && transferDict.hasOwnProperty(i - 1)) {
                transferSources.push(i - 1);
            }
            for (var sourceIndex = 0; sourceIndex < transferSources.length; sourceIndex++) {
                var sourceRound = /** @type {number} */ (transferSources[sourceIndex]);
                collectTransfers(transferDict[sourceRound]);
            }
            var positiveRecipients = [];
            var recipientProgressById = /** @type {Record<string, RecipientProgress>} */ ({});
            for (var recipientKey in combinedTransfers) {
                if (!combinedTransfers.hasOwnProperty(recipientKey)) {
                    continue;
                }
                var recipientAmount = /** @type {number} */ (combinedTransfers[recipientKey]);
                if (!(recipientAmount > 0)) {
                    continue;
                }
                totalRecipientTransfer += recipientAmount;
                positiveRecipients.push({ id: recipientKey, amount: recipientAmount });
            }
            for (var progressIdx = 0; progressIdx < positiveRecipients.length; progressIdx++) {
                var progressEntry = /** @type {TransferRecipient} */ (positiveRecipients[progressIdx]);
                recipientProgressById[progressEntry.id] = prepareRecipientBar(i, progressEntry.id, progressEntry.amount);
            }

            // ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ Bounding-box: compute the furthest right any transfer slice
            //    will reach during ANY animation phase, then clamp
            //    transferHoldingLeft so the bounding box fits within postPosition.
            var maxSliceWidth = 0;
            var maxArrivalRight = 0;
            for (var bbIdx = 0; bbIdx < positiveRecipients.length; bbIdx++) {
                var bbEntry = recipientProgressById[/** @type {TransferRecipient} */ (positiveRecipients[bbIdx]).id];
                if (!bbEntry || !bbEntry.geometry) continue;
                var bbGeom = bbEntry.geometry;
                if (bbGeom.sliceWidth > maxSliceWidth) {
                    maxSliceWidth = bbGeom.sliceWidth;
                }
                // Arrival right edge = startLeft + sliceLeft + sliceWidth
                //                    = startLeft + targetBarWidth
                var arrRight = startLeft + bbGeom.targetBarWidth;
                if (arrRight > maxArrivalRight) {
                    maxArrivalRight = arrRight;
                }
            }
            // No clamping needed ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ slices intentionally stage past quota line
            for (var j = 0; j < candidates.length; j++) {
                var candidateId = /** @type {CandidateMeta} */ (candidates[j]).id;
                var currentData = getCountEntry(countDict, i, candidateId);
                var previousData = getCountEntry(countDict, i - 1, candidateId);
                if (!currentData && !previousData) {
                    continue;
                }
                var donorFlag = currentData && currentData["transfers"];
                if (donorFlag) {
                    var previousTotal = 0;
                    if (previousData && isFinite(previousData["total"])) {
                        previousTotal = previousData["total"];
                    } else if (currentData && isFinite(currentData["total"])) {
                        previousTotal = currentData["total"];
                    }
                    var currentTotal = currentData && isFinite(currentData["total"]) ? currentData["total"] : Math.max(previousTotal - totalRecipientTransfer, 0);
                    var statusText = getDisplayStatus(currentData);
                    if (!statusText) {
                        statusText = getDisplayStatus(previousData);
                    }
                    var previousOrder = previousData && isFinite(previousData["order"]) ? previousData["order"] : (currentData && isFinite(currentData["order"]) ? currentData["order"] : 0);
                    var finalOrder = currentData && isFinite(currentData["order"]) ? currentData["order"] : previousOrder;
                    var top = topMargin + (previousOrder * rowHeight);
                    var bar = $("#candidate" + candidateId);
                    bar.stop(true, false);
                    bar.width(previousTotal * qFactor);
                    var leftEdge = startLeft + previousTotal * qFactor;
                    var finalText = buildTransferDisplayText(previousTotal, currentTotal, statusText, maxVoteFormatWidth, maxDeltaFormatWidth, countNumber >= firstDecimalRound);
                    var donorFinalised = false;
                    function applyDonorFinalState() {
                        if (donorFinalised) {
                            return;
                        }
                        bar.stop(true, false);
                        bar.width(currentTotal * qFactor);
                        bar.html(finalText);
                        donorFinalised = true;
                    }
                    if (!transfered) {
                        for (var t = 0; t < candidates.length; t++) {
                            var recipientId = /** @type {CandidateMeta} */ (candidates[t]).id;
                            var recipientData = getCountEntry(countDict, i, recipientId);
                            var recipientPrevious = getCountEntry(countDict, i - 1, recipientId);
                            var recipientTransfers = combinedTransfers.hasOwnProperty(recipientId) ? /** @type {number} */ (combinedTransfers[recipientId]) : 0;
                            if (recipientTransfers <= 0 || (recipientData && recipientData["transfers"])) {
                                continue;
                            }
                            var previousTotalValue = recipientPrevious && isFinite(recipientPrevious["total"]) ? recipientPrevious["total"] : 0;
                            var recipientProgress = recipientProgressById.hasOwnProperty(recipientId) ? /** @type {RecipientProgress} */ (recipientProgressById[recipientId]) : prepareRecipientBar(i, recipientId, recipientTransfers);
                            var recipientFinalTotal = recipientProgress ? recipientProgress.finalTotal : (recipientData && isFinite(recipientData["total"]) ? recipientData["total"] : (previousTotalValue + Math.max(recipientTransfers, 0)));
                            var geometry = recipientProgress && recipientProgress.geometry ? recipientProgress.geometry : computeRecipientSliceGeometry(previousTotalValue, recipientTransfers, recipientFinalTotal, qFactor);
                            var sliceWidth = geometry.sliceWidth;
                            var arrivalLeft = startLeft + geometry.sliceLeft;
                            var recipientOrder = resolveStartOrder(recipientProgress, recipientPrevious, recipientId, recipientData);
                            var transferSlice = $('<div class="votes" data-candidate="' + recipientId + '"></div>');
                            leftEdge = leftEdge - sliceWidth;
                            transferSlice.css({
                                width: sliceWidth + 'px',
                                left: leftEdge + 'px',
                                top: top + 'px',
                            });
                            var recipientColour = candidatesDict[recipientId] ? /** @type {CandidateMeta} */ (candidatesDict[recipientId]).colour : null;
                            applyVoteColour(transferSlice, recipientColour);
                            transferSlice.data('transferProgress', recipientProgress);
                            transferSlice.data('round', i);
                            transferSlice.data('geometry', geometry);
                            var recipientBar = $("#candidate" + recipientId);
                            recipientBar.stop(true, false);
                            applyDonorFinalState();
                            if (isLastCount) {
                                finalRoundSliceCounter += 1;
                            }
                            pendingTransferSlices += 1;
                            transferSlice
                                .appendTo("#animation").delay(300 * speed)
                                .animate({
                                    top: topMargin + (recipientOrder * rowHeight),
                                    left: transferHoldingLeft
                                }, 900 * speed, function () {
                                    if (isPaused || !running) {
                                        return;
                                    }
                                    earlyStage = false;
                                }).delay(100 * speed)
                                .animate({ left: arrivalLeft }, 900 * speed, function () {
                                    if (isPaused || !running) {
                                        return;
                                    }
                                    var targetId = /** @type {string} */ ($(this).data('candidate'));
                                    var roundNumber = /** @type {number} */ ($(this).data('round'));
                                    var progress = /** @type {RecipientProgress | null} */ ($(this).data('transferProgress') || null);
                                    var current = getCountEntry(countDict, roundNumber, targetId);
                                    var currentOrder = progress ? progress.targetOrder : (current && isFinite(current["order"]) ? current["order"] : 0);
                                    var finalTotalValue = progress ? progress.finalTotal : (current && isFinite(current["total"]) ? current["total"] : 0);
                                    var previousEntry = getCountEntry(countDict, roundNumber - 1, targetId);
                                    var statusValue = progress ? progress.statusText : getDisplayStatus(current);
                                    if (!statusValue) {
                                        statusValue = getDisplayStatus(previousEntry);
                                    }
                                    var previousTotalValue = progress ? progress.previousTotal : (previousEntry && isFinite(previousEntry["total"]) ? previousEntry["total"] : 0);
                                    var displayText = progress ? progress.textValue : buildTransferDisplayText(previousTotalValue, finalTotalValue, statusValue, maxVoteFormatWidth, maxDeltaFormatWidth, countNumber >= firstDecimalRound);
                                    if (isNonTransferableCandidateId(targetId)) {
                                        currentOrder = resolveNonTransferableOrder();
                                    }
                                    var recipientBar = $("#candidate" + targetId);
                                    recipientBar.stop(true, false);
                                    var sliceGeometry = /** @type {SliceGeometry | undefined} */ ($(this).data('geometry'));
                                    if (!sliceGeometry && progress && progress.geometry) {
                                        sliceGeometry = progress.geometry;
                                    }
                                    if (!sliceGeometry) {
                                        sliceGeometry = computeRecipientSliceGeometry(previousTotalValue, combinedTransfers.hasOwnProperty(targetId) ? /** @type {number} */ (combinedTransfers[targetId]) : 0, finalTotalValue, qFactor);
                                    }
                                    recipientBar.width(sliceGeometry.targetBarWidth);
                                    recipientBar.html(displayText);
                                    recipientBar.data('finalOrder', currentOrder);
                                    recipientBar.removeData('pendingTransfer');
                                    recipientBar.removeData('pendingTransferRound');
                                    $("#cname" + targetId).data('finalOrder', currentOrder);
                                    $(this).remove();
                                    handleTransferSliceCompletion(roundNumber, isLastCount);
                                    if (!running) {
                                        $(".active").addClass("completed");
                                        $(".stageNumber").removeClass("active");
                                    }
                                });
                        }
                        transfered = true;
                    }
                    if (!donorFinalised) {
                        applyDonorFinalState();
                    }
                    if (isNonTransferableCandidateId(candidateId)) {
                        finalOrder = resolveNonTransferableOrder();
                    }
                    bar.data('finalOrder', finalOrder);
                    $("#cname" + candidateId).data('finalOrder', finalOrder);
                } else if (currentData) {
                    var recipientBar = $("#candidate" + candidateId);
                    var pendingRound = recipientBar.data('pendingTransferRound');
                    var pendingInfo = recipientBar.data('pendingTransfer');
                    if (!(pendingRound === i && pendingInfo)) {
                        var newTotal = currentData["total"] || 0;
                        var displayStatus = getDisplayStatus(currentData);
                        if (!displayStatus) {
                            displayStatus = getDisplayStatus(previousData);
                        }
                        var previousTotalValue = previousData && isFinite(previousData["total"]) ? previousData["total"] : 0;
                        var displayText = buildTransferDisplayText(previousTotalValue, newTotal, displayStatus, maxVoteFormatWidth, maxDeltaFormatWidth, countNumber >= firstDecimalRound);
                        recipientBar
                            .width(newTotal * qFactor)
                            .html(displayText);
                        var currentOrderValue = currentData.hasOwnProperty("order") ? currentData["order"] : null;
                        if (isNonTransferableCandidateId(candidateId)) {
                            currentOrderValue = resolveNonTransferableOrder();
                        }
                        if (currentOrderValue !== null && typeof currentOrderValue !== 'undefined') {
                            recipientBar.data('finalOrder', currentOrderValue);
                            $("#cname" + candidateId).data('finalOrder', currentOrderValue);
                        }
                    }
                }
            }
            if (!transfered && positiveRecipients.length) {
                for (var r = 0; r < positiveRecipients.length; r++) {
                    var recipient = /** @type {TransferRecipient} */ (positiveRecipients[r]);
                    var recipientId = recipient.id;
                    var transferAmount = recipient.amount;
                    if (!(transferAmount > 0)) {
                        continue;
                    }
                    var recipientCurrent = getCountEntry(countDict, i, recipientId);
                    var recipientPrevious = getCountEntry(countDict, i - 1, recipientId);
                    var previousTotal = recipientPrevious ? recipientPrevious["total"] || 0 : 0;
                    var recipientProgress = recipientProgressById.hasOwnProperty(recipientId) ? /** @type {RecipientProgress} */ (recipientProgressById[recipientId]) : prepareRecipientBar(i, recipientId, transferAmount);
                    var sliceOrder = resolveStartOrder(recipientProgress, recipientPrevious, recipientId, recipientCurrent);
                    var sliceTop = topMargin + (sliceOrder * rowHeight);
                    var recipientColour = candidatesDict[recipientId] ? /** @type {CandidateMeta} */ (candidatesDict[recipientId]).colour : null;
                    var recipientFinal = recipientProgress ? recipientProgress.finalTotal : (recipientCurrent && isFinite(recipientCurrent["total"]) ? recipientCurrent["total"] : previousTotal + Math.max(transferAmount, 0));
                    var geometry = recipientProgress && recipientProgress.geometry ? recipientProgress.geometry : computeRecipientSliceGeometry(previousTotal, transferAmount, recipientFinal, qFactor);
                    var transferSlice = $('<div class="votes" data-candidate="' + recipientId + '"></div>');
                    transferSlice.css({
                        width: geometry.sliceWidth + 'px',
                        left: transferHoldingLeft + 'px',
                        top: sliceTop + 'px',
                    });
                    applyVoteColour(transferSlice, recipientColour);
                    transferSlice.data('transferProgress', recipientProgress);
                    transferSlice.data('round', i);
                    transferSlice.data('geometry', geometry);
                    var recipientArrivalLeft = startLeft + geometry.sliceLeft;
                    var recipientBar = $("#candidate" + recipientId);
                    recipientBar.stop(true, false);
                    if (isLastCount) {
                        finalRoundSliceCounter += 1;
                    }
                    pendingTransferSlices += 1;
                    transferSlice
                        .appendTo("#animation")
                        .animate({ left: recipientArrivalLeft }, 900 * speed, function () {
                            if (isPaused || !running) {
                                return;
                            }
                            var targetId = /** @type {string} */ ($(this).data('candidate'));
                            var roundNumber = /** @type {number} */ ($(this).data('round'));
                            var progress = /** @type {RecipientProgress | null} */ ($(this).data('transferProgress') || null);
                            var targetCurrent = getCountEntry(countDict, roundNumber, targetId);
                            var targetPrevious = getCountEntry(countDict, roundNumber - 1, targetId);
                            var finalTotal = progress ? progress.finalTotal : (targetCurrent && isFinite(targetCurrent["total"]) ? targetCurrent["total"] : 0);
                            var prevTotal = progress ? progress.previousTotal : (targetPrevious && isFinite(targetPrevious["total"]) ? targetPrevious["total"] : 0);
                            var statusText = progress ? progress.statusText : getDisplayStatus(targetCurrent);
                            if (!statusText) {
                                statusText = getDisplayStatus(targetPrevious);
                            }
                            var textValue = progress ? progress.textValue : buildTransferDisplayText(prevTotal, finalTotal, statusText, maxVoteFormatWidth, maxDeltaFormatWidth, countNumber >= firstDecimalRound);
                            var targetOrder = progress ? progress.targetOrder : (targetCurrent && isFinite(targetCurrent["order"]) ? targetCurrent["order"] : (targetPrevious && isFinite(targetPrevious["order"]) ? targetPrevious["order"] : 0));
                            if (isNonTransferableCandidateId(targetId)) {
                                targetOrder = resolveNonTransferableOrder();
                            }
                            var bar = $("#candidate" + targetId);
                            bar.stop(true, false);
                            var sliceGeometry = /** @type {SliceGeometry | undefined} */ ($(this).data('geometry'));
                            if (!sliceGeometry && progress && progress.geometry) {
                                sliceGeometry = progress.geometry;
                            }
                            if (!sliceGeometry) {
                                sliceGeometry = computeRecipientSliceGeometry(prevTotal, finalTotal - prevTotal, finalTotal, qFactor);
                            }
                            bar.width(sliceGeometry.targetBarWidth);
                            bar.html(textValue);
                            bar.data('finalOrder', targetOrder);
                            bar.removeData('pendingTransfer');
                            bar.removeData('pendingTransferRound');
                            $("#cname" + targetId).data('finalOrder', targetOrder);
                            $(this).remove();
                            handleTransferSliceCompletion(roundNumber, isLastCount);
                            if (!running) {
                                $(".active").addClass("completed");
                                $(".stageNumber").removeClass("active");
                            }
                        });
                }
                transfered = true;
            }
            if (pendingTransferSlices === 0) {
                finalizeRoundTransitions(i);
            }
            if (isLastCount && finalRoundSliceCounter === 0) {
                requestFinalStatusUpdate(i);
            }
        } else {
            running = false;
            clearInterval(loop);
            loop = undefined;
            finalizeActiveAnimations();
            $(".active").addClass("completed");
            $(".stageNumber").removeClass("active");
            setPauseReplayIcon("repeat");
        }
        countNumber += 1;

    }

    function finalizeActiveAnimations() {
        $("#animation .votes, #animation .candidateLabel, #animation .pctLabel").stop(true, true);
    }

    function pause() {
        if (isPaused) return;
        clearInterval(loop);
        loop = undefined;
        // Freeze all shim-driven animations in-place without clearing queues.
        window.__evAnimationPaused = true;
        isPaused = true;
        running = false;
        setPauseReplayIcon("play");
    }

    function resume() {
        if (!isPaused && running) return;
        if (loop) {
            clearInterval(loop);
            loop = undefined;
        }
        window.__evAnimationPaused = false;
        isPaused = false;
        running = true;
        setPauseReplayIcon("pause");
        if (running) {
            loop = window.setInterval(advanceCount, 4000 * speed);
        }
    }

    /** @param {number} s */
    function replay(s) {
        window.__evAnimationPaused = false;
        if (running) {
            clearInterval(loop);
        }
        loop = undefined;
        finalizeActiveAnimations();
        $("#count-span").text("1");
        $(".candidateLabel").remove();
        $(".votes").remove();
        $(".pctLabel").remove();
        speed = s;
        isPaused = false;
        firstCount();
        countNumber = 2;
        loop = window.setInterval(advanceCount, 4000 * speed);
        running = true;
        setPauseReplayIcon("pause");
    }

    function step() {
        window.__evAnimationPaused = false;
        isPaused = false;
        if (running) {
            clearInterval(loop);
        }
        loop = undefined;
        finalizeActiveAnimations();
        playStep(countNumber);
        if (running) {
            loop = window.setInterval(advanceCount, 4000 * speed);
        }
    }

    /** @param {number} i */
    function jumpToStep(i) {
        window.__evAnimationPaused = false;
        isPaused = false;
        if (running) {
            clearInterval(loop);
        }
        loop = undefined;
        finalizeActiveAnimations();
        countNumber = i;
        playStep(countNumber);
        if (running) {
            loop = window.setInterval(advanceCount, 4000 * speed);
        }
        if ($("#pause-replay").hasClass("fa-repeat")) {
            setPauseReplayIcon("play");
        }
    }

    function again() {
        window.__evAnimationPaused = false;
        isPaused = false;
        if (running) {
            clearInterval(loop);
        }
        loop = undefined;
        finalizeActiveAnimations();
        if (earlyStage && countNumber > 2) {
            countNumber -= 2;
        } else if (countNumber > 1) {
            countNumber--;
        }
        playStep(countNumber);
        if (running) {
            loop = window.setInterval(advanceCount, 4000 * speed);
        }
        if ($("#pause-replay").hasClass("fa-repeat")) {
            setPauseReplayIcon("play");
        }
    }

    /** @param {number} i */
    function playStep(i) {
        countNumber = i;
        if (countNumber in countDict) {
            $('div').stop(true, true);
            $(".candidateLabel:not(.static-info-label)").remove();
            $(".votes:not(.static-info-bar):not(.static-text-label)").remove();
            $(".pctLabel:not(.static-pct-label)").remove();
            if (i > 1) {
                for (var j = 0; j < candidates.length; j++) {
                    var previousEntry = getCountEntry(countDict, i - 1, /** @type {CandidateMeta} */ (candidates[j]).id);
                    if (!previousEntry) {
                        continue;
                    }
                    var labelClass = 'candidateLabel';
                    if (/** @type {CandidateMeta} */ (candidates[j])["party"]) {
                        labelClass += ' ' + /** @type {CandidateMeta} */ (candidates[j])["party"] + '_label';
                    }
                    var label = $('<div id="cname' + /** @type {CandidateMeta} */ (candidates[j]).id + '" class="' + labelClass + '" style="top:' + (topMargin + (previousEntry["order"] * rowHeight)) + 'px;left:' + leftPadding + 'px;width:' + nameSpace + 'px;">' + /** @type {CandidateMeta} */ (candidates[j])["name"] + '</div>');
                    label.appendTo("#animation");
                    decorateLabel(label, /** @type {CandidateMeta} */ (candidates[j]).colour);

                    var vote = $('<div data-candidate="' + /** @type {CandidateMeta} */ (candidates[j]).id + '" id="candidate' + /** @type {CandidateMeta} */ (candidates[j]).id + '" class="votes" style="top:' + (topMargin + (previousEntry["order"] * rowHeight)) + 'px;left:' + startLeft + 'px;"></div>');
                    vote.appendTo("#animation");
                    applyVoteColour(vote, /** @type {CandidateMeta} */ (candidates[j]).colour);
                    var previousTotal = previousEntry["total"] || 0;
                    vote.width(previousTotal * qFactor).html(buildTransferDisplayText(0, previousTotal, null, maxVoteFormatWidth, maxDeltaFormatWidth, countNumber >= firstDecimalRound));
                    // Create percentage div
                    var pctText = formatPct(previousTotal, validPoll);
                    var pctDiv = $('<div id="pct' + /** @type {CandidateMeta} */ (candidates[j]).id + '" class="pctLabel" style="' +
                        'top:' + (topMargin + (previousEntry["order"] * rowHeight)) + 'px;left:' + (leftPadding + nameSpace) + 'px;' +
                        'width:' + pctWidth + 'px;' +
                        '">' + pctText + '</div>');
                    pctDiv.appendTo('#animation');
                }
                advanceCount();
            } else {
                firstCount();
                countNumber = 2;
            }
        }
    }

    /** @param {number} roundNumber @param {boolean} isLastCount */
    function handleTransferSliceCompletion(roundNumber, isLastCount) {
        if (isLastCount) {
            handleFinalSliceCompletion(roundNumber);
        }
        pendingTransferSlices = Math.max(0, pendingTransferSlices - 1);
        if (pendingTransferSlices === 0) {
            finalizeRoundTransitions(roundNumber);
        }
    }

    /** @param {number} roundNumber */
    function finalizeRoundTransitions(roundNumber) {
        if (completedReorderRounds.hasOwnProperty(roundNumber) && completedReorderRounds[roundNumber]) {
            return;
        }
        completedReorderRounds[roundNumber] = true;
        // Update percentage divs after transfers settle (Option B)
        if (countDict.hasOwnProperty(roundNumber)) {
            var rd = /** @type {Record<string, CountEntry>} */ (countDict[roundNumber]);
            for (var ci = 0; ci < candidates.length; ci++) {
                var cid = /** @type {CandidateMeta} */ (candidates[ci]).id;
                var cEntry = rd.hasOwnProperty(cid) ? rd[cid] : null;
                var cTotal = cEntry ? (cEntry["total"] || 0) : 0;
                var pctEl = $("#pct" + cid);
                if (pctEl.length && /** @type {number} */ (validPoll) > 0) {
                    pctEl.text(formatPct(cTotal, validPoll));
                }
            }
        }
        finalizeCandidateReorder(roundNumber);
        applyDeferredElectionStatuses(roundNumber);
        if (roundNumber === counts && finalRoundSliceCounter === 0) {
            requestFinalStatusUpdate(roundNumber);
        }
    }

    /** @param {number} roundNumber */
    function finalizeCandidateReorder(roundNumber) {
        if (!countDict.hasOwnProperty(roundNumber)) {
            return;
        }
        var roundData = /** @type {Record<string, CountEntry>} */ (countDict[roundNumber]);
        for (var index = 0; index < candidates.length; index++) {
            var candidateId = /** @type {CandidateMeta} */ (candidates[index]).id;
            if (isNonTransferableCandidateId(candidateId)) {
                var fixedOrder = resolveNonTransferableOrder();
                var fixedTop = topMargin + (fixedOrder * rowHeight);
                var fixedBar = $("#candidate" + candidateId);
                if (fixedBar.length) {
                    fixedBar.stop(true, false);
                    fixedBar.css({ top: fixedTop });
                    fixedBar.data('finalOrder', fixedOrder);
                }
                var fixedLabel = $("#cname" + candidateId);
                if (fixedLabel.length) {
                    fixedLabel.stop(true, false);
                    fixedLabel.css({ top: fixedTop });
                    fixedLabel.data('finalOrder', fixedOrder);
                }
                var fixedPct = $("#pct" + candidateId);
                if (fixedPct.length) {
                    fixedPct.stop(true, false);
                    fixedPct.css({ top: fixedTop });
                }
                if (roundData.hasOwnProperty(candidateId) && roundData[candidateId]) {
                    /** @type {CountEntry} */ (roundData[candidateId]).order = fixedOrder;
                }
                if (candidatesDict.hasOwnProperty(candidateId)) {
                    /** @type {CandidateMeta} */ (candidatesDict[candidateId]).order = fixedOrder;
                }
                continue;
            }
            var entry = roundData.hasOwnProperty(candidateId) ? roundData[candidateId] : null;
            var targetOrder = null;
            if (entry && isFinite(entry["order"])) {
                targetOrder = entry["order"];
            } else if (candidatesDict.hasOwnProperty(candidateId) && isFinite(/** @type {CandidateMeta} */ (candidatesDict[candidateId]).order)) {
                targetOrder = /** @type {number} */ (/** @type {CandidateMeta} */ (candidatesDict[candidateId]).order);
            }
            if (targetOrder === null) {
                continue;
            }
            var targetTop = topMargin + (targetOrder * rowHeight);
            var bar = $("#candidate" + candidateId);
            if (bar.length) {
                bar.stop(true, false);
                bar.animate({ top: targetTop }, 500 * speed);
                bar.data('finalOrder', targetOrder);
            }
            var label = $("#cname" + candidateId);
            if (label.length) {
                label.stop(true, false);
                label.animate({ top: targetTop }, 500 * speed);
                label.data('finalOrder', targetOrder);
            }
            var pctDiv = $("#pct" + candidateId);
            if (pctDiv.length) {
                pctDiv.stop(true, false);
                pctDiv.animate({ top: targetTop }, 500 * speed);
            }
            if (candidatesDict.hasOwnProperty(candidateId)) {
                /** @type {CandidateMeta} */ (candidatesDict[candidateId]).order = targetOrder;
            }
        }
    }

    /** @param {number} roundNumber */
    function applyDeferredElectionStatuses(roundNumber) {
        if (!deferredElectionStatuses.hasOwnProperty(roundNumber)) {
            return;
        }
        var pendingStatuses = deferredElectionStatuses[roundNumber];
        if (!pendingStatuses) {
            return;
        }
        for (var candidateKey in pendingStatuses) {
            if (!pendingStatuses.hasOwnProperty(candidateKey)) {
                continue;
            }
            var roundEntry = getCountEntry(countDict, roundNumber, candidateKey);
            if (!roundEntry) {
                continue;
            }
            var finalStatus = getFinalStatus(roundEntry);
            if (!finalStatus) {
                var storedStatus = pendingStatuses[candidateKey];
                if (storedStatus && typeof storedStatus.status === 'string') {
                    finalStatus = storedStatus.status;
                } else if (typeof storedStatus === 'string') {
                    finalStatus = storedStatus;
                }
            }
            if (!finalStatus && candidatesDict.hasOwnProperty(candidateKey)) {
                var storedMeta = candidatesDict[candidateKey];
                if (storedMeta && typeof storedMeta.status === 'string') {
                    finalStatus = storedMeta.status;
                }
            }
            if (typeof finalStatus !== 'string') {
                finalStatus = '';
            }
            roundEntry.finalStatus = finalStatus;
            roundEntry.status = finalStatus;
            roundEntry.displayStatus = finalStatus;
            pendingStatuses[candidateKey] = {
                status: finalStatus,
                revealed: true
            };
            if (candidatesDict.hasOwnProperty(candidateKey)) {
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).status = finalStatus;
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).finalStatus = finalStatus;
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).displayStatus = finalStatus;
            }
            for (var candidateIdx = 0; candidateIdx < candidates.length; candidateIdx++) {
                if (candidates[candidateIdx] && /** @type {CandidateMeta} */ (candidates[candidateIdx]).id === candidateKey) {
                    /** @type {CandidateMeta} */ (candidates[candidateIdx]).status = finalStatus;
                    /** @type {CandidateMeta} */ (candidates[candidateIdx]).finalStatus = finalStatus;
                    /** @type {CandidateMeta} */ (candidates[candidateIdx]).displayStatus = finalStatus;
                    break;
                }
            }
            var previousEntry = roundNumber > 1 ? getCountEntry(countDict, roundNumber - 1, candidateKey) : null;
            var previousTotal = previousEntry && isFinite(previousEntry["total"]) ? previousEntry["total"] : 0;
            var currentTotal = roundEntry && isFinite(roundEntry["total"]) ? roundEntry["total"] : previousTotal;
            var displayText = buildTransferDisplayText(previousTotal, currentTotal, finalStatus, maxVoteFormatWidth, maxDeltaFormatWidth, roundNumber >= firstDecimalRound);
            var bar = $("#candidate" + candidateKey);
            if (bar.length) {
                bar.html(displayText);
            }
        }
    }

    /** @param {number} roundNumber */
    function resetDeferredElectionStatusesForRound(roundNumber) {
        if (!deferredElectionStatuses.hasOwnProperty(roundNumber)) {
            return;
        }
        var roundStatuses = deferredElectionStatuses[roundNumber];
        if (!roundStatuses) {
            return;
        }
        for (var candidateKey in roundStatuses) {
            if (!roundStatuses.hasOwnProperty(candidateKey)) {
                continue;
            }
            var storedEntry = roundStatuses[candidateKey];
            var finalStatus = '';
            if (!storedEntry || typeof storedEntry.status !== 'string') {
                roundStatuses[candidateKey] = { status: '', revealed: false };
            } else {
                finalStatus = storedEntry.status;
                /** @type {DeferredStatus} */ (roundStatuses[candidateKey]).revealed = false;
            }
            var roundEntry = getCountEntry(countDict, roundNumber, candidateKey);
            if (roundEntry) {
                roundEntry.status = '';
                roundEntry.displayStatus = '';
                if (typeof finalStatus === 'string') {
                    roundEntry.finalStatus = finalStatus;
                }
            }
            if (candidatesDict.hasOwnProperty(candidateKey)) {
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).displayStatus = '';
            }
            for (var candidateIdx = 0; candidateIdx < candidates.length; candidateIdx++) {
                if (candidates[candidateIdx] && /** @type {CandidateMeta} */ (candidates[candidateIdx]).id === candidateKey) {
                    /** @type {CandidateMeta} */ (candidates[candidateIdx]).displayStatus = '';
                    break;
                }
            }
        }
    }


    /** @param {Record<string, CountEntry>} singleCountDict @param {number} roundNumber */
    function adjustOrder(singleCountDict, roundNumber) {
        var candidateEntries = /** @type {OrderEntry[]} */ ([]);
        var nonTransferableKey = null;

        /** @param {unknown} value @param {unknown} fallback */
        function normaliseNumber(value, fallback) {
            if (typeof value === 'number' && isFinite(value)) {
                return value;
            }
            var parsed = parseFloat(value);
            if (!isNaN(parsed) && isFinite(parsed)) {
                return parsed;
            }
            if (typeof fallback === 'number' && isFinite(fallback)) {
                return fallback;
            }
            return 0;
        }

        /** @param {unknown} value */
        function normaliseRound(value) {
            if (typeof value === 'number' && isFinite(value)) {
                return value;
            }
            var parsed = parseInt(value, 10);
            if (isNaN(parsed)) {
                return Number.MAX_VALUE;
            }
            return parsed;
        }

        /** @param {CountEntry | null | undefined} currentEntry @param {CountEntry | null | undefined} previousEntry @param {CandidateMeta | null | undefined} storedMeta */
        function resolveStatus(currentEntry, previousEntry, storedMeta) {
            if (currentEntry) {
                var currentFinal = getFinalStatus(currentEntry);
                if (currentFinal) {
                    return currentFinal;
                }
                if (typeof currentEntry["status"] === 'string' && currentEntry["status"]) {
                    return currentEntry["status"];
                }
            }
            if (previousEntry) {
                var previousFinal = getFinalStatus(previousEntry);
                if (previousFinal) {
                    return previousFinal;
                }
                if (typeof previousEntry["status"] === 'string' && previousEntry["status"]) {
                    return previousEntry["status"];
                }
            }
            if (storedMeta && typeof storedMeta.status === 'string' && storedMeta.status) {
                return storedMeta.status;
            }
            return '';
        }

        /** @param {CountEntry | null | undefined} previousEntry @param {CandidateMeta | null | undefined} storedMeta @param {unknown} fallbackIndex @returns {number} */
        function resolveBaseOrder(previousEntry, storedMeta, fallbackIndex) {
            if (previousEntry && isFinite(previousEntry["order"])) {
                return previousEntry["order"];
            }
            if (storedMeta && isFinite(storedMeta.order)) {
                return /** @type {number} */ (storedMeta.order);
            }
            if (storedMeta && isFinite(storedMeta.baseOrder)) {
                return /** @type {number} */ (storedMeta.baseOrder);
            }
            if (typeof fallbackIndex === 'number') {
                return fallbackIndex;
            }
            return 0;
        }

        /** @param {string} candidateKey */
        function determineExclusionRound(candidateKey) {
            if (!candidateKey) {
                return null;
            }
            if (manualExclusionRounds.hasOwnProperty(candidateKey)) {
                var manualRound = manualExclusionRounds[candidateKey];
                var numericManual = parseInt(manualRound, 10);
                if (isFinite(numericManual) && numericManual > 0) {
                    return numericManual;
                }
            }
            var recorded = getRecordedRound(candidateKey, 'excluded');
            var numericRecorded = parseInt(recorded, 10);
            if (isFinite(numericRecorded) && numericRecorded > 0) {
                return numericRecorded;
            }
            return null;
        }

        /** @param {string} candidateKey */
        function determineElectionRound(candidateKey) {
            if (!candidateKey) {
                return null;
            }
            var recorded = getRecordedRound(candidateKey, 'elected');
            var numericRecorded = parseInt(recorded, 10);
            if (isFinite(numericRecorded) && numericRecorded > 0) {
                return numericRecorded;
            }
            if (candidatesDict.hasOwnProperty(candidateKey)) {
                var storedMeta = candidatesDict[candidateKey];
                if (storedMeta && typeof storedMeta.electedRound === 'number' && isFinite(storedMeta.electedRound) && storedMeta.electedRound > 0) {
                    return storedMeta.electedRound;
                }
            }
            return null;
        }

        /** @param {string} candidateKey @param {string} statusLabel @param {number | string} roundNumber */
        function enforceStatusTiming(candidateKey, statusLabel, roundNumber) {
            if (!statusLabel || typeof statusLabel !== 'string') {
                return statusLabel;
            }
            var statusCategory = normaliseStatusLabel(statusLabel);
            var numericRound = parseInt(roundNumber, 10);
            if (!isFinite(numericRound) || numericRound <= 0) {
                return statusLabel;
            }
            if (statusCategory === 'excluded') {
                var exclusionRound = determineExclusionRound(candidateKey);
                if (typeof exclusionRound === 'number' && isFinite(exclusionRound) && exclusionRound > numericRound) {
                    return '';
                }
                return statusLabel;
            }
            if (statusCategory === 'elected') {
                var electionRound = determineElectionRound(candidateKey);
                if (typeof electionRound === 'number' && isFinite(electionRound) && electionRound > numericRound) {
                    return '';
                }
                // Don't show Elected until the candidate has surpassed the quota.
                // On the final round, updateFinalRoundStatuses() handles position-based
                // election for candidates who are elected without reaching quota.
                if (/** @type {number} */ (quotaValue) > 0) {
                    var candidateEntry = singleCountDict.hasOwnProperty(candidateKey) ? singleCountDict[candidateKey] : null;
                    var candidateTotal = candidateEntry && isFinite(candidateEntry.total) ? candidateEntry.total : 0;
                    if (candidateTotal < /** @type {number} */ (quotaValue)) {
                        return '';
                    }
                }
            }
            if (statusCategory === 'not_elected') {
                var finalRound = parseInt(counts, 10);
                if (isFinite(finalRound) && finalRound > numericRound) {
                    return '';
                }
            }
            return statusLabel;
        }

        /** @param {string} candidateKey @param {string} statusCategory @param {number} roundNumber */
        function shouldDeferElectionStatus(candidateKey, statusCategory, roundNumber) {
            if (statusCategory !== 'elected') {
                return false;
            }
            var electionRound = determineElectionRound(candidateKey);
            if (typeof electionRound !== 'number' || !isFinite(electionRound)) {
                return false;
            }
            return electionRound === roundNumber;
        }

        /** @param {string} candidateKey @param {CountEntry | null | undefined} previousEntry @param {CandidateMeta | null | undefined} storedMeta @param {number} fallbackIndex */
        function ensureEntry(candidateKey, previousEntry, storedMeta, fallbackIndex) {
            var existing = singleCountDict.hasOwnProperty(candidateKey) ? singleCountDict[candidateKey] : null;
            var fallbackTotal = previousEntry && isFinite(previousEntry["total"]) ? previousEntry["total"] : 0;
            var fallbackStatus = resolveStatus(existing, previousEntry, storedMeta);
            var fallbackOrder = resolveBaseOrder(previousEntry, storedMeta, fallbackIndex);
            if (!existing) {
                existing = {
                    total: fallbackTotal,
                    status: fallbackStatus,
                    displayStatus: fallbackStatus,
                    finalStatus: fallbackStatus,
                    order: fallbackOrder,
                    transfers: false
                };
                singleCountDict[candidateKey] = existing;
            } else {
                existing.total = normaliseNumber(existing.total, fallbackTotal);
                if ((!existing.status || typeof existing.status !== 'string') && fallbackStatus) {
                    existing.status = fallbackStatus;
                }
                if ((!existing.displayStatus || typeof existing.displayStatus !== 'string') && fallbackStatus) {
                    existing.displayStatus = fallbackStatus;
                }
                if ((!existing.finalStatus || typeof existing.finalStatus !== 'string') && fallbackStatus) {
                    existing.finalStatus = fallbackStatus;
                }
                if (!isFinite(existing.order)) {
                    existing.order = fallbackOrder;
                }
            }
            return existing;
        }

        /** @param {string} statusCategory */
        function orderPriority(statusCategory) {
            if (statusCategory === 'elected') {
                return 0;
            }
            if (statusCategory === 'continuing') {
                return 1;
            }
            if (statusCategory === 'not_elected') {
                return 2;
            }
            if (statusCategory === 'excluded') {
                return 3;
            }
            return 1;
        }

        for (var idx = 0; idx < candidates.length; idx++) {
            var candidateMeta = /** @type {CandidateMeta} */ (candidates[idx]);
            var candidateKey = candidateMeta.id;
            if (isNonTransferableCandidateId(candidateKey)) {
                nonTransferableKey = candidateKey;
                continue;
            }
            var previousEntry = roundNumber > 1 ? getCountEntry(countDict, roundNumber - 1, candidateKey) : null;
            var storedMeta = candidatesDict.hasOwnProperty(candidateKey) ? candidatesDict[candidateKey] : null;
            var entry = ensureEntry(candidateKey, previousEntry, storedMeta, idx);
            var statusLabel = resolveStatus(entry, previousEntry, storedMeta);
            statusLabel = enforceStatusTiming(candidateKey, statusLabel, roundNumber);
            var statusCategory = normaliseStatusLabel(statusLabel);
            var displayStatus = statusLabel;
            if (shouldDeferElectionStatus(candidateKey, statusCategory, roundNumber)) {
                displayStatus = '';
                if (!deferredElectionStatuses.hasOwnProperty(roundNumber)) {
                    deferredElectionStatuses[roundNumber] = {};
                }
                var existingDeferred = /** @type {Record<string, DeferredStatus>} */ (deferredElectionStatuses[roundNumber])[candidateKey];
                var alreadyRevealed = existingDeferred && existingDeferred.revealed ? true : false;
                /** @type {Record<string, DeferredStatus>} */ (deferredElectionStatuses[roundNumber])[candidateKey] = {
                    status: statusLabel,
                    revealed: alreadyRevealed
                };
            }
            if (entry) {
                entry.finalStatus = statusLabel;
                entry.status = displayStatus;
                entry.displayStatus = displayStatus;
            }
            recordStatusRound(candidateKey, statusLabel, roundNumber);
            var recordedRound = getRecordedRound(candidateKey, statusCategory);
            var numericRound = normaliseRound(recordedRound);
            var totalVotes = normaliseNumber(entry.total, previousEntry ? previousEntry["total"] : 0);
            entry.total = totalVotes;
            var previousOrder = previousEntry && isFinite(previousEntry["order"]) ? previousEntry["order"] : null;
            var storedOrder = storedMeta && isFinite(storedMeta.order) ? storedMeta.order : null;
            var baseOrder = storedMeta && isFinite(storedMeta.baseOrder) ? storedMeta.baseOrder : idx;
            var frozenOrder = frozenExclusionOrders.hasOwnProperty(candidateKey) && isFinite(frozenExclusionOrders[candidateKey]) ? frozenExclusionOrders[candidateKey] : null;

            candidateEntries.push({
                key: candidateKey,
                statusLabel: statusLabel,
                statusCategory: statusCategory,
                round: numericRound,
                total: totalVotes,
                previousOrder: isFinite(previousOrder) ? previousOrder : (isFinite(entry.order) ? entry.order : null),
                storedOrder: storedOrder,
                baseOrder: baseOrder,
                frozenOrder: frozenOrder,
                displayStatus: displayStatus
            });
        }

        candidateEntries.sort(function (a, b) {
            var priorityA = orderPriority(a.statusCategory);
            var priorityB = orderPriority(b.statusCategory);
            if (priorityA !== priorityB) {
                return priorityA - priorityB;
            }
            if (a.statusCategory === 'elected') {
                if (a.round !== b.round) {
                    return a.round - b.round;
                }
                if (Math.abs(a.total - b.total) > 1e-9) {
                    return b.total - a.total;
                }
            } else if (a.statusCategory === 'excluded') {
                var frozenA = /** @type {number} */ (isFinite(a.frozenOrder) ? a.frozenOrder : Number.MAX_VALUE);
                var frozenB = /** @type {number} */ (isFinite(b.frozenOrder) ? b.frozenOrder : Number.MAX_VALUE);
                if (frozenA !== frozenB) {
                    return frozenA - frozenB;
                }
                if (a.round !== b.round) {
                    return a.round - b.round;
                }
                if (Math.abs(a.total - b.total) > 1e-9) {
                    return b.total - a.total;
                }
            } else {
                if (Math.abs(a.total - b.total) > 1e-9) {
                    return b.total - a.total;
                }
            }
            var prevA = /** @type {number} */ (isFinite(a.previousOrder) ? a.previousOrder : Number.MAX_VALUE);
            var prevB = /** @type {number} */ (isFinite(b.previousOrder) ? b.previousOrder : Number.MAX_VALUE);
            if (prevA !== prevB) {
                return prevA - prevB;
            }
            var storedA = /** @type {number} */ (isFinite(a.storedOrder) ? a.storedOrder : Number.MAX_VALUE);
            var storedB = /** @type {number} */ (isFinite(b.storedOrder) ? b.storedOrder : Number.MAX_VALUE);
            if (storedA !== storedB) {
                return storedA - storedB;
            }
            var baseA = /** @type {number} */ (isFinite(a.baseOrder) ? a.baseOrder : Number.MAX_VALUE);
            var baseB = /** @type {number} */ (isFinite(b.baseOrder) ? b.baseOrder : Number.MAX_VALUE);
            if (baseA !== baseB) {
                return baseA - baseB;
            }
            if (a.key < b.key) {
                return -1;
            }
            if (a.key > b.key) {
                return 1;
            }
            return 0;
        });

        for (var assignIndex = 0; assignIndex < candidateEntries.length; assignIndex++) {
            var candidateInfo = /** @type {OrderEntry} */ (candidateEntries[assignIndex]);
            var candidateKey = candidateInfo.key;
            var targetOrder = assignIndex;
            if (candidateInfo.statusCategory === 'excluded') {
                frozenExclusionOrders[candidateKey] = targetOrder;
            }
            var finalStatusLabel = (typeof candidateInfo.statusLabel === 'string') ? candidateInfo.statusLabel : '';
            var displayStatusValue = (typeof candidateInfo.displayStatus === 'string') ? candidateInfo.displayStatus : finalStatusLabel;
            if (!singleCountDict.hasOwnProperty(candidateKey)) {
                singleCountDict[candidateKey] = {
                    total: candidateInfo.total,
                    status: displayStatusValue,
                    displayStatus: displayStatusValue,
                    finalStatus: finalStatusLabel,
                    order: targetOrder,
                    transfers: false
                };
            } else {
                /** @type {CountEntry} */ (singleCountDict[candidateKey]).order = targetOrder;
                /** @type {CountEntry} */ (singleCountDict[candidateKey]).total = candidateInfo.total;
                /** @type {CountEntry} */ (singleCountDict[candidateKey]).status = displayStatusValue;
                /** @type {CountEntry} */ (singleCountDict[candidateKey]).displayStatus = displayStatusValue;
                /** @type {CountEntry} */ (singleCountDict[candidateKey]).finalStatus = finalStatusLabel;
            }
            if (candidatesDict.hasOwnProperty(candidateKey)) {
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).order = targetOrder;
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).status = finalStatusLabel;
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).finalStatus = finalStatusLabel;
                /** @type {CandidateMeta} */ (candidatesDict[candidateKey]).displayStatus = displayStatusValue;
            }
        }

        if (nonTransferableKey !== null) {
            var storedNonTransferable = candidatesDict.hasOwnProperty(nonTransferableKey) ? candidatesDict[nonTransferableKey] : null;
            var previousNonTransferable = roundNumber > 1 ? getCountEntry(countDict, roundNumber - 1, nonTransferableKey) : null;
            var baseNonTransferableOrder = isFinite(nonTransferableBaseOrder) ? nonTransferableBaseOrder : (candidates.length ? candidates.length - 1 : candidateEntries.length);
            var nonTransferableEntry = singleCountDict.hasOwnProperty(nonTransferableKey) ? singleCountDict[nonTransferableKey] : null;
            if (!nonTransferableEntry) {
                var fallbackStatus = resolveStatus(null, previousNonTransferable, storedNonTransferable);
                var fallbackTotal = previousNonTransferable && isFinite(previousNonTransferable["total"]) ? previousNonTransferable["total"] : 0;
                var fallbackOrder = resolveBaseOrder(previousNonTransferable, storedNonTransferable, baseNonTransferableOrder);
                nonTransferableEntry = {
                    total: fallbackTotal,
                    status: fallbackStatus,
                    displayStatus: fallbackStatus,
                    finalStatus: fallbackStatus,
                    order: fallbackOrder,
                    transfers: false
                };
                singleCountDict[nonTransferableKey] = nonTransferableEntry;
            } else {
                nonTransferableEntry.total = normaliseNumber(nonTransferableEntry.total, previousNonTransferable ? previousNonTransferable["total"] : 0);
                if (!nonTransferableEntry.status && storedNonTransferable && storedNonTransferable.status) {
                    nonTransferableEntry.status = storedNonTransferable.status;
                    nonTransferableEntry.displayStatus = storedNonTransferable.status;
                    nonTransferableEntry.finalStatus = storedNonTransferable.status;
                }
            }
            var resolvedOrder = /** @type {number} */ (nonTransferableEntry && isFinite(nonTransferableEntry.order) ? nonTransferableEntry.order : baseNonTransferableOrder);
            if (!isFinite(resolvedOrder) || resolvedOrder < candidateEntries.length) {
                resolvedOrder = candidateEntries.length;
            }
            nonTransferableEntry.order = resolvedOrder;
            if (storedNonTransferable) {
                storedNonTransferable.order = resolvedOrder;
                if (nonTransferableEntry.status) {
                    storedNonTransferable.status = nonTransferableEntry.status;
                    storedNonTransferable.displayStatus = nonTransferableEntry.status;
                    storedNonTransferable.finalStatus = nonTransferableEntry.status;
                }
            }
        }
    }

    /** @param {number} n */
    function updateCounter(n) {
        $(".stageNumber").removeClass("completed")
        for (i = 1; i < n; i++) {
            $("#stageNumber-" + i).addClass("completed")
        }
    };

    /** @param {number} n */
    function setActiveMarker(n) {
        $(".stageNumber").removeClass("active")
        $("#stageNumber-" + n).addClass("active")
    }
}
