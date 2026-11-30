import SwiftUI

struct SummaryView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        List {
            section("Done", model.state.blocks.filter(\.isDone))
            section("Did not fit", model.state.blocks.filter(\.didNotFit))
            section("Still open", model.state.blocks.filter { !$0.isDone && !$0.didNotFit })
            Section("Re-plans today") {
                LabeledContent("Accepted", value: "\(EventLog.countToday(.replanAccepted))")
                LabeledContent("Dismissed", value: "\(EventLog.countToday(.replanDismissed))")
            }
        }
        .navigationTitle("Today")
    }

    private func section(_ title: String, _ blocks: [FlexibleBlock]) -> some View {
        Section(title) {
            if blocks.isEmpty { Text("None").foregroundStyle(.secondary) }
            ForEach(blocks) { Text($0.title) }
        }
    }
}

#Preview {
    SummaryView().environmentObject(AppModel(state: DayState()))
}
