import SwiftUI

struct ReplanCardView: View {
    @EnvironmentObject private var model: AppModel
    let proposal: [FlexibleBlock]
    @State private var adjusting = false
    @State private var saving = false

    init(proposal: [FlexibleBlock]) { self.proposal = proposal }

    private var changed: [FlexibleBlock] {
        proposal.filter { new in model.state.blocks.first { $0.id == new.id } != new }
    }

    var body: some View {
        Section {
            Text("You're \(model.state.overrunMinutes) minutes over. Here's the rest of your day.")
                .font(.headline)
            if changed.isEmpty { Text("Nothing else needs to move.") }
            ForEach(changed) { block in
                LabeledContent(block.title,
                               value: block.didNotFit ? "Did not fit" : TimeFormatting.range(block.start, block.end))
            }
            HStack {
                Button("Accept") {
                    saving = true
                    Task { await model.accept(proposal); saving = false }
                }
                .buttonStyle(.borderedProminent)
                Button("Adjust") { adjusting = true }.buttonStyle(.bordered)
                Spacer()
                Button("Not now") { model.dismiss() }.buttonStyle(.borderless)
            }
            .disabled(saving)
            if let overrun = OverrunDetector.detect(blocks: model.state.blocks, now: Date()) {
                Button("I already finished \(overrun.block.title)") {
                    Task { await model.markDone(overrun.block.id) }
                }
                .buttonStyle(.borderless)
            }
        }
        .sheet(isPresented: $adjusting) { AdjustView(draft: changed) }
    }
}

/// Edit start times with pickers (deliberately no drag-and-drop).
private struct AdjustView: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var close
    @State var draft: [FlexibleBlock]

    private var problem: String? {
        let moved = draft.filter { !$0.didNotFit }
        let ids = Set(draft.map(\.id))
        let others = model.state.blocks.filter { !ids.contains($0.id) && !$0.isDone && !$0.didNotFit && $0.end > Date() }
        for (i, a) in moved.enumerated() {
            if a.start < Date().addingTimeInterval(-60) { return "\(a.title) starts in the past." }
            if a.end > model.state.hardStop { return "\(a.title) ends after your hard stop." }
            if model.state.fixedEvents.contains(where: { a.start < $0.end && a.end > $0.start })
                || (Array(moved.dropFirst(i + 1)) + others).contains(where: { a.start < $0.end && a.end > $0.start }) {
                return "\(a.title) overlaps something else."
            }
        }
        return nil
    }

    var body: some View {
        NavigationStack {
            Form {
                ForEach($draft) { $block in
                    Section(block.title) {
                        Toggle("Keep today", isOn: Binding(get: { !block.didNotFit },
                                                           set: { block.didNotFit = !$0 }))
                        if !block.didNotFit {
                            DatePicker("Start", selection: $block.scheduledStart, displayedComponents: .hourAndMinute)
                        }
                    }
                }
                if let problem { Text(problem).foregroundStyle(.red) }
            }
            .navigationTitle("Adjust")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { close() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Accept") {
                        let result = draft
                        close()
                        Task { await model.accept(result) }
                    }
                    .disabled(problem != nil)
                }
            }
        }
    }
}

#Preview {
    let now = Date()
    let block = FlexibleBlock(id: "b", title: "Email catch-up", estimatedDuration: 1800, priority: .must,
                              calendarEventId: "b", scheduledStart: now.addingTimeInterval(600))
    var state = DayState()
    state.overrunMinutes = 35
    return List { ReplanCardView(proposal: [block]) }
        .environmentObject(AppModel(state: state))
}
